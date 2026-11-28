-- Guest captains.
--
-- The admin can appoint a guest (cricket_match_guests) as a captain. A guest
-- can't sign in, so the admin acts for them: the admin already calls tosses and
-- makes the bat/bowl choice for any captain; now the admin also drafts on a
-- guest captain's turn.
--
-- create_cricket_match takes each captain as EITHER a teammate's id
-- (p_captain_a / p_captain_b) OR a 1-based position in p_guest_names
-- (p_guest_captain_a / p_guest_captain_b), because guests get their ids here.

-- True when the side's captain is a guest (has no profile).
create function private.cricket_captain_is_guest(p_match_id uuid, p_side char(1))
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.cricket_match_players mp
    join public.cricket_match_guests g on g.id = mp.user_id and g.match_id = mp.match_id
    where mp.match_id = p_match_id and mp.side = p_side and mp.is_captain
  )
$$;

-- "Team Ravi": now also for a guest captain.
create or replace function private.cricket_side_name(p_match_id uuid, p_side char(1))
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select 'Team ' || split_part(btrim(private.cricket_player_name(p_match_id, mp.user_id)), ' ', 1)
     from public.cricket_match_players mp
     where mp.match_id = p_match_id and mp.side = p_side and mp.is_captain),
    'Team ' || p_side
  )
$$;

-- ---------------------------------------------------------------------------
-- Create a match: captains can be teammates or guests
-- ---------------------------------------------------------------------------

drop function public.create_cricket_match(text, timestamptz, smallint, boolean, uuid, uuid, text[]);

create function public.create_cricket_match(
  p_name text, p_starts_at timestamptz, p_overs smallint, p_last_man_stands boolean,
  p_captain_a uuid, p_captain_b uuid, p_guest_names text[] default '{}',
  p_guest_captain_a smallint default null, p_guest_captain_b smallint default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_team uuid := private.my_team_id();
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_guests text[] := coalesce(p_guest_names, '{}');
  v_guest_ids uuid[] := '{}';
  v_guest_id uuid;
  v_cap_a uuid;
  v_cap_b uuid;
  i integer;
begin
  if not private.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  -- Each captain is exactly one of: a teammate, or a guest.
  if (p_captain_a is null) = (p_guest_captain_a is null) or (p_captain_b is null) = (p_guest_captain_b is null) then
    raise exception 'captains_must_differ';
  end if;
  if p_captain_a = p_captain_b or p_guest_captain_a = p_guest_captain_b then raise exception 'captains_must_differ'; end if;
  if (select count(*) from public.profiles
      where id in (p_captain_a, p_captain_b) and team_id = v_team)
     <> (case when p_captain_a is null then 0 else 1 end) + (case when p_captain_b is null then 0 else 1 end) then
    raise exception 'captain_not_in_team';
  end if;
  if p_guest_captain_a is not null and p_guest_captain_a not between 1 and cardinality(v_guests)
     or p_guest_captain_b is not null and p_guest_captain_b not between 1 and cardinality(v_guests) then
    raise exception 'captain_not_in_team';
  end if;
  if p_overs is null or p_overs not between 1 and 50 then raise exception 'invalid_overs'; end if;
  if char_length(v_name) not between 2 and 60 then raise exception 'invalid_name'; end if;
  if p_starts_at is null or p_starts_at < now() - interval '1 day' or p_starts_at > now() + interval '60 days' then
    raise exception 'invalid_start_time';
  end if;
  if cardinality(v_guests) > 30 then raise exception 'too_many_guests'; end if;

  insert into public.cricket_matches (team_id, name, starts_at, overs, last_man_stands, created_by)
  values (v_team, v_name, p_starts_at, p_overs, coalesce(p_last_man_stands, true), auth.uid())
  returning id into v_id;

  for i in 1 .. cardinality(v_guests) loop
    insert into public.cricket_match_guests (match_id, name, created_by)
    values (v_id, private.cricket_clean_guest_name(v_guests[i]), auth.uid())
    returning id into v_guest_id;
    v_guest_ids := v_guest_ids || v_guest_id;
  end loop;

  v_cap_a := coalesce(p_captain_a, v_guest_ids[p_guest_captain_a]);
  v_cap_b := coalesce(p_captain_b, v_guest_ids[p_guest_captain_b]);

  insert into public.cricket_match_players (match_id, user_id, side, is_captain)
  values (v_id, v_cap_a, 'A', true), (v_id, v_cap_b, 'B', true);

  -- Guest ids match no device, so they get nothing.
  perform private.send_cricket_push(
    array_remove(array[v_cap_a, v_cap_b], auth.uid()),
    'You''re a captain for ' || v_name,
    'Toss for first pick, then draft your team.',
    v_id, 'pick-toss'
  );
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Draft pick: the captain whose turn it is, or the admin for a guest captain.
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

  select count(*) into v_picks from public.cricket_match_players
  where match_id = p_match_id and pick_no is not null;
  v_turn := case when v_picks % 2 = 0 then v_match.first_pick_side
                 when v_match.first_pick_side = 'A' then 'B' else 'A' end;

  if private.cricket_is_captain(p_match_id, v_turn) then
    v_my_side := v_turn;
  elsif private.is_admin() and private.cricket_captain_is_guest(p_match_id, v_turn) then
    v_my_side := v_turn;  -- picking for a guest captain
  elsif private.cricket_is_captain(p_match_id) then
    raise exception 'not_your_turn';
  else
    raise exception 'captain_only' using errcode = '42501';
  end if;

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
            where mp.match_id = p_match_id and mp.is_captain and mp.side <> v_my_side
              and mp.user_id is distinct from auth.uid()),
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
-- Privileges
-- ---------------------------------------------------------------------------

revoke execute on function private.cricket_captain_is_guest(uuid, char) from public, anon, authenticated;

revoke execute on function
  public.create_cricket_match(text, timestamptz, smallint, boolean, uuid, uuid, text[], smallint, smallint)
from public, anon;

grant execute on function
  public.create_cricket_match(text, timestamptz, smallint, boolean, uuid, uuid, text[], smallint, smallint)
to authenticated;
