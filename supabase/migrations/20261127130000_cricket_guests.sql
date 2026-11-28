-- Cricket guest players.
--
-- Gully cricket: whoever turns up plays, app or no app. The admin can add guest
-- players to one match by name. Guests go into the draft pool next to the
-- teammates, get picked like anyone else, bat, bowl and show in the score.
--
-- A guest's id (cricket_match_guests.id) is used wherever a user id is used
-- for a player: cricket_match_players.user_id and event payloads. So
-- cricket_match_players.user_id no longer references profiles: it is a
-- teammate's profile id OR a guest id of that match.
--
-- Guests can't sign in, so they can't be captains (who draft) or umpires (who
-- score). Pushes skip them naturally: they have no devices.

create table public.cricket_match_guests (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.cricket_matches (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index cricket_match_guests_match_idx on public.cricket_match_guests (match_id);

alter table public.cricket_match_guests enable row level security;
revoke all on public.cricket_match_guests from anon, authenticated;
grant select on public.cricket_match_guests to authenticated;

create policy "Members read match guests" on public.cricket_match_guests
  for select to authenticated
  using (match_id in (select m.id from public.cricket_matches m where m.team_id = (select private.my_team_id())));

-- Player rows can now hold guest ids. Rows of a teammate who later leaves stay,
-- so old rosters and scorecards still add up (the app shows "Former player").
alter table public.cricket_match_players drop constraint cricket_match_players_user_id_fkey;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The draft pool: teammates AND this match's guests not in the match yet.
create or replace function private.cricket_players_left(p_match_id uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select c.id
  from (
    select p.id
    from public.cricket_matches m
    join public.profiles p on p.team_id = m.team_id
    where m.id = p_match_id
    union all
    select g.id from public.cricket_match_guests g where g.match_id = p_match_id
  ) c
  where not exists (
    select 1 from public.cricket_match_players mp
    where mp.match_id = p_match_id and mp.user_id = c.id
  )
$$;

-- A player's display name, teammate or guest.
create function private.cricket_player_name(p_match_id uuid, p_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select p.display_name from public.profiles p where p.id = p_id),
    (select g.name from public.cricket_match_guests g where g.id = p_id and g.match_id = p_match_id),
    'A player'
  )
$$;

-- Trimmed, single-spaced guest name, or an exception.
create function private.cricket_clean_guest_name(p_name text)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if char_length(v_name) not between 1 and 40 then raise exception 'invalid_guest_name'; end if;
  return v_name;
end;
$$;

-- Guests can be added or removed while the draft is open, and also after it
-- ends as long as umpires and the toss aren't set (the draft then reopens).
create function private.cricket_guests_editable(p_match public.cricket_matches)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_match.status = 'picking'
    or (p_match.status = 'ready' and p_match.toss_winner_side is null
        and not exists (select 1 from public.cricket_match_players mp where mp.match_id = p_match.id and mp.is_umpire))
$$;

-- ---------------------------------------------------------------------------
-- Create a match, now with guests
-- ---------------------------------------------------------------------------

drop function public.create_cricket_match(text, timestamptz, smallint, boolean, uuid, uuid);

create function public.create_cricket_match(
  p_name text, p_starts_at timestamptz, p_overs smallint, p_last_man_stands boolean,
  p_captain_a uuid, p_captain_b uuid, p_guest_names text[] default '{}'
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_team uuid := private.my_team_id();
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_guest text;
begin
  if not private.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  if p_captain_a is null or p_captain_b is null or p_captain_a = p_captain_b then
    raise exception 'captains_must_differ';
  end if;
  if (select count(*) from public.profiles where id in (p_captain_a, p_captain_b) and team_id = v_team) <> 2 then
    raise exception 'captain_not_in_team';
  end if;
  if p_overs is null or p_overs not between 1 and 50 then raise exception 'invalid_overs'; end if;
  if char_length(v_name) not between 2 and 60 then raise exception 'invalid_name'; end if;
  if p_starts_at is null or p_starts_at < now() - interval '1 day' or p_starts_at > now() + interval '60 days' then
    raise exception 'invalid_start_time';
  end if;
  if coalesce(cardinality(p_guest_names), 0) > 30 then raise exception 'too_many_guests'; end if;

  insert into public.cricket_matches (team_id, name, starts_at, overs, last_man_stands, created_by)
  values (v_team, v_name, p_starts_at, p_overs, coalesce(p_last_man_stands, true), auth.uid())
  returning id into v_id;

  insert into public.cricket_match_players (match_id, user_id, side, is_captain)
  values (v_id, p_captain_a, 'A', true), (v_id, p_captain_b, 'B', true);

  foreach v_guest in array coalesce(p_guest_names, '{}') loop
    insert into public.cricket_match_guests (match_id, name, created_by)
    values (v_id, private.cricket_clean_guest_name(v_guest), auth.uid());
  end loop;

  perform private.send_cricket_push(
    array_remove(array[p_captain_a, p_captain_b], auth.uid()),
    'You''re a captain for ' || v_name,
    'Toss for first pick, then draft your team.',
    v_id, 'pick-toss'
  );
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin adds / removes a guest on an existing match
-- ---------------------------------------------------------------------------

create function public.cricket_add_guest(p_match_id uuid, p_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_name text := private.cricket_clean_guest_name(p_name);
  v_id uuid;
begin
  if not private.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if not private.cricket_guests_editable(v_match) then raise exception 'draft_locked'; end if;
  if (select count(*) from public.cricket_match_guests where match_id = p_match_id) >= 30 then
    raise exception 'too_many_guests';
  end if;

  insert into public.cricket_match_guests (match_id, name, created_by)
  values (p_match_id, v_name, auth.uid())
  returning id into v_id;

  -- A late arrival after the draft ended: reopen it so they can be picked.
  if v_match.status = 'ready' then
    update public.cricket_matches set status = 'picking' where id = p_match_id;
  end if;
  return v_id;
end;
$$;

-- Only a guest nobody has picked yet (undo the pick first).
create function public.cricket_remove_guest(p_match_id uuid, p_guest_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
begin
  if not private.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if not private.cricket_guests_editable(v_match) then raise exception 'draft_locked'; end if;
  if exists (select 1 from public.cricket_match_players where match_id = p_match_id and user_id = p_guest_id) then
    raise exception 'guest_already_picked';
  end if;

  delete from public.cricket_match_guests where id = p_guest_id and match_id = p_match_id;
  if not found then raise exception 'guest_not_found'; end if;

  -- That guest was the last one left to pick: the draft is complete.
  if v_match.status = 'picking' and v_match.first_pick_side is not null
     and not exists (select 1 from private.cricket_players_left(p_match_id)) then
    update public.cricket_matches set status = 'ready' where id = p_match_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Draft pick: same rules, but the push names the player via the helper (a
-- guest has no profile, and a null name would blank the whole message).
-- ---------------------------------------------------------------------------

create or replace function public.cricket_draft_pick(p_match_id uuid, p_user_id uuid)
returns smallint
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_my_side char(1);
  v_picks integer;
  v_turn char(1);
  v_left integer;
begin
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if v_match.status <> 'picking' or v_match.first_pick_side is null then raise exception 'not_picking'; end if;

  select r.side into v_my_side from private.cricket_my_role(p_match_id) r where r.is_captain;
  if v_my_side is null then raise exception 'captain_only' using errcode = '42501'; end if;

  select count(*) into v_picks from public.cricket_match_players
  where match_id = p_match_id and pick_no is not null;
  v_turn := case when v_picks % 2 = 0 then v_match.first_pick_side
                 when v_match.first_pick_side = 'A' then 'B' else 'A' end;
  if v_turn <> v_my_side then raise exception 'not_your_turn'; end if;

  if not exists (select 1 from private.cricket_players_left(p_match_id) l where l = p_user_id) then
    raise exception 'player_not_available';
  end if;
  select count(*) into v_left from private.cricket_players_left(p_match_id);
  -- One left after an even number of picks = odd pool: common player or give away.
  if v_left = 1 and v_picks % 2 = 0 then raise exception 'leftover_choice'; end if;

  insert into public.cricket_match_players (match_id, user_id, side, pick_no)
  values (p_match_id, p_user_id, v_my_side, v_picks + 1);
  v_left := v_left - 1;

  if v_left = 0 then
    update public.cricket_matches set status = 'ready' where id = p_match_id;
    perform private.send_cricket_push(
      private.cricket_team_except_me(p_match_id),
      'Teams are set for ' || v_match.name,
      private.cricket_side_name(p_match_id, 'A') || ' vs ' || private.cricket_side_name(p_match_id, 'B') || '. See who''s on your side.',
      p_match_id, 'teams'
    );
  elsif v_left = 1 and (v_picks + 1) % 2 = 0 then
    -- Leftover: either captain decides.
    perform private.send_cricket_push(
      array(select mp.user_id from public.cricket_match_players mp
            where mp.match_id = p_match_id and mp.is_captain and mp.user_id is distinct from auth.uid()),
      'One player left',
      'Make them the common player, or give them to a team.',
      p_match_id, 'draft'
    );
  else
    perform private.send_cricket_push(
      array(select mp.user_id from public.cricket_match_players mp
            where mp.match_id = p_match_id and mp.is_captain and mp.side <> v_my_side),
      'Your pick',
      private.cricket_player_name(p_match_id, p_user_id) || ' just went to '
        || private.cricket_side_name(p_match_id, v_my_side) || '. ' || v_left || ' left.',
      p_match_id, 'draft'
    );
  end if;
  return (v_picks + 1)::smallint;
end;
$$;

-- ---------------------------------------------------------------------------
-- Umpires must be teammates (they score on their phone), not guests.
-- ---------------------------------------------------------------------------

create or replace function public.cricket_appoint_umpires(p_match_id uuid, p_umpire_a uuid, p_umpire_b uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
begin
  if not private.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if v_match.status not in ('ready', 'live', 'break') then raise exception 'teams_not_ready'; end if;
  if (select count(*) from public.profiles where id in (p_umpire_a, p_umpire_b) and team_id = v_match.team_id) <> 2 then
    raise exception 'umpire_needs_app';
  end if;

  update public.cricket_match_players set is_umpire = false where match_id = p_match_id and is_umpire;
  update public.cricket_match_players set is_umpire = true
  where match_id = p_match_id and ((user_id = p_umpire_a and side = 'A') or (user_id = p_umpire_b and side = 'B'));
  if (select count(*) from public.cricket_match_players where match_id = p_match_id and is_umpire) <> 2 then
    raise exception 'umpire_must_be_on_that_side';
  end if;

  perform private.send_cricket_push(
    array_remove(array[p_umpire_a, p_umpire_b], auth.uid()),
    'You''re an umpire for ' || v_match.name,
    'You score while your team fields. Your Score button appears on match day.',
    p_match_id, 'score'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges and realtime
-- ---------------------------------------------------------------------------

revoke execute on function
  private.cricket_player_name(uuid, uuid),
  private.cricket_clean_guest_name(text),
  private.cricket_guests_editable(public.cricket_matches)
from public, anon, authenticated;

revoke execute on function
  public.create_cricket_match(text, timestamptz, smallint, boolean, uuid, uuid, text[]),
  public.cricket_add_guest(uuid, text),
  public.cricket_remove_guest(uuid, uuid)
from public, anon;

grant execute on function
  public.create_cricket_match(text, timestamptz, smallint, boolean, uuid, uuid, text[]),
  public.cricket_add_guest(uuid, text),
  public.cricket_remove_guest(uuid, uuid)
to authenticated;

alter publication supabase_realtime add table public.cricket_match_guests;
