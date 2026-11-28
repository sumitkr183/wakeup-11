-- Cricket mode.
--
-- The admin creates a match and appoints two captains. Captain B calls a coin
-- toss for first pick, then the captains draft the rest of the team one player
-- at a time. The admin appoints one umpire per side, captain B calls the match
-- toss and the winner chooses to bat or bowl. The FIELDING side's umpire scores
-- every ball; everyone else watches live.
--
-- Same conventions as 20261019120000_init.sql:
--   * tables are read-only for team members (RLS); every write is a security
--     definer function that checks the caller's role;
--   * search_path = '' and fully qualified names everywhere.
--
-- Scoring is event-sourced: every umpire action is one row in cricket_events
-- (a ball, a new batter, a retirement, a new bowler, a strike swap, the end of
-- an innings). Every phone replays the events with the same pure TypeScript
-- reducer (src/features/cricket/scoring-engine.ts) to get the score, who is on
-- strike, figures, target and result. Undo = delete the last event.
--
-- Coin tosses are flipped here with random(), so no phone can fake one.
--
-- Pushes use data.type 'cricket' and the 'cricket-updates' Android channel, and
-- are sent WITHOUT the silent headless twin that private.send_push adds, so a
-- cricket message never reaches the alarm background task.

create type public.cricket_match_status as enum (
  'picking',   -- captains appointed: first-pick toss, then the draft
  'ready',     -- teams picked: umpires, match toss, bat/bowl choice
  'live',      -- being scored
  'break',     -- innings break (1st innings ended, 2nd not started)
  'finished'
);

create table public.cricket_matches (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  starts_at timestamptz not null,
  overs smallint not null check (overs between 1 and 50),
  last_man_stands boolean not null default true,
  status public.cricket_match_status not null default 'picking',
  first_pick_side char(1) check (first_pick_side in ('A', 'B')),
  toss_winner_side char(1) check (toss_winner_side in ('A', 'B')),
  batting_first_side char(1) check (batting_first_side in ('A', 'B')),
  winner_side char(1) check (winner_side in ('A', 'B')),  -- null + finished = tie
  result_text text check (char_length(result_text) <= 120),
  -- Scores saved with the result, for the results list (no replay needed):
  -- {"innings": [{"side": "A", "runs": 142, "wickets": 6, "balls": 120}, ...]}
  summary jsonb,
  -- Bumped by every scoring write AND undo. Realtime can't filter DELETEs on
  -- cricket_events by match, so viewers listen to this row instead.
  last_event_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index cricket_matches_team_idx on public.cricket_matches (team_id, starts_at desc);

create table public.cricket_match_players (
  match_id uuid not null references public.cricket_matches (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  side char(1) not null check (side in ('A', 'B', 'C')),  -- C = common player (plays for both)
  is_captain boolean not null default false,
  is_umpire boolean not null default false,
  pick_no smallint,  -- order in the draft; null for captains
  primary key (match_id, user_id),
  check (not (is_captain and side = 'C')),
  check (not (is_umpire and side = 'C'))
);
create unique index cricket_one_captain_per_side on public.cricket_match_players (match_id, side) where is_captain;
create unique index cricket_one_umpire_per_side on public.cricket_match_players (match_id, side) where is_umpire;
create index cricket_match_players_user_idx on public.cricket_match_players (user_id);

create table public.cricket_events (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.cricket_matches (id) on delete cascade,
  innings smallint not null check (innings in (1, 2)),
  seq integer not null check (seq >= 1),
  kind text not null check (kind in (
    'setup',        -- {striker, non_striker, bowler}
    'ball',         -- {runs, extra: null|'wd'|'nb'|'b', wicket: null|{out_id, how}}
    'new_batter',   -- {user_id}
    'retire',       -- {user_id}
    'new_bowler',   -- {user_id}
    'swap_strike',  -- {}
    'end_innings'   -- {reason: 'overs'|'all_out'|'target'|'declared'|'rain'|'time'}
  )),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (match_id, innings, seq)
);

-- ---------------------------------------------------------------------------
-- Helpers (private schema)
-- ---------------------------------------------------------------------------

create function private.cricket_my_role(p_match_id uuid)
returns table (side char(1), is_captain boolean, is_umpire boolean)
language sql stable security definer set search_path = ''
as $$
  select mp.side, mp.is_captain, mp.is_umpire
  from public.cricket_match_players mp
  where mp.match_id = p_match_id and mp.user_id = auth.uid()
$$;

create function private.cricket_is_captain(p_match_id uuid, p_side char(1) default null)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.cricket_match_players mp
    where mp.match_id = p_match_id and mp.user_id = auth.uid() and mp.is_captain
      and (p_side is null or mp.side = p_side)
  )
$$;

-- The umpire on duty is the FIELDING side's umpire. Null until bat/bowl is chosen.
create function private.cricket_on_duty_umpire(p_match_id uuid, p_innings smallint)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select mp.user_id
  from public.cricket_matches m
  join public.cricket_match_players mp on mp.match_id = m.id and mp.is_umpire
  where m.id = p_match_id
    and m.batting_first_side is not null
    and mp.side = case
      when (p_innings = 1) = (m.batting_first_side = 'A') then 'B'  -- A batting -> B fields
      else 'A'
    end
$$;

-- Teammates not yet in the match (the draft pool still to pick).
create function private.cricket_players_left(p_match_id uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select p.id
  from public.cricket_matches m
  join public.profiles p on p.team_id = m.team_id
  where m.id = p_match_id
    and not exists (
      select 1 from public.cricket_match_players mp
      where mp.match_id = m.id and mp.user_id = p.id
    )
$$;

-- "Team Rohan": named after the captain's first name.
create function private.cricket_side_name(p_match_id uuid, p_side char(1))
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select 'Team ' || split_part(btrim(p.display_name), ' ', 1)
     from public.cricket_match_players mp
     join public.profiles p on p.id = mp.user_id
     where mp.match_id = p_match_id and mp.side = p_side and mp.is_captain),
    'Team ' || p_side
  )
$$;

-- Visible push for cricket news. No headless twin (unlike private.send_push):
-- data.type 'cricket' on its own channel, so it can never start an alarm.
create function private.send_cricket_push(
  p_user_ids uuid[], p_title text, p_body text, p_match_id uuid, p_screen text default null
)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_total integer;
  v_offset integer := 0;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'to', d.push_token,
    'title', p_title,
    'body', p_body,
    'sound', 'default',
    'channelId', 'cricket-updates',
    'priority', 'high',
    'ttl', 3600,
    'data', jsonb_strip_nulls(jsonb_build_object('type', 'cricket', 'matchId', p_match_id, 'screen', p_screen))
  )), '[]'::jsonb)
  into v_messages
  from public.devices d
  where d.user_id = any (p_user_ids) and d.push_token is not null;

  v_total := jsonb_array_length(v_messages);
  while v_offset < v_total loop
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := (
        select jsonb_agg(m.message order by m.idx)
        from jsonb_array_elements(v_messages) with ordinality as m(message, idx)
        where m.idx > v_offset and m.idx <= v_offset + 100
      ),
      headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb
    );
    v_offset := v_offset + 100;
  end loop;
end;
$$;

-- Everyone on the match's team except the person who caused the push.
create function private.cricket_team_except_me(p_match_id uuid)
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(p.id), '{}')
  from public.cricket_matches m
  join public.profiles p on p.team_id = m.team_id
  where m.id = p_match_id and p.id is distinct from auth.uid()
$$;

-- ---------------------------------------------------------------------------
-- RLS: team members read everything about their team's matches
-- ---------------------------------------------------------------------------

alter table public.cricket_matches enable row level security;
alter table public.cricket_match_players enable row level security;
alter table public.cricket_events enable row level security;

revoke all on public.cricket_matches, public.cricket_match_players, public.cricket_events from anon, authenticated;
grant select on public.cricket_matches, public.cricket_match_players, public.cricket_events to authenticated;

create policy "Members read team matches" on public.cricket_matches
  for select to authenticated using (team_id = (select private.my_team_id()));

-- The subquery is itself filtered by the policy above.
create policy "Members read match players" on public.cricket_match_players
  for select to authenticated
  using (match_id in (select m.id from public.cricket_matches m where m.team_id = (select private.my_team_id())));

create policy "Members read score events" on public.cricket_events
  for select to authenticated
  using (match_id in (select m.id from public.cricket_matches m where m.team_id = (select private.my_team_id())));

-- ---------------------------------------------------------------------------
-- Admin creates the match and appoints two captains
-- ---------------------------------------------------------------------------

create function public.create_cricket_match(
  p_name text, p_starts_at timestamptz, p_overs smallint, p_last_man_stands boolean,
  p_captain_a uuid, p_captain_b uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_team uuid := private.my_team_id();
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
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

  insert into public.cricket_matches (team_id, name, starts_at, overs, last_man_stands, created_by)
  values (v_team, v_name, p_starts_at, p_overs, coalesce(p_last_man_stands, true), auth.uid())
  returning id into v_id;

  insert into public.cricket_match_players (match_id, user_id, side, is_captain)
  values (v_id, p_captain_a, 'A', true), (v_id, p_captain_b, 'B', true);

  perform private.send_cricket_push(
    array_remove(array[p_captain_a, p_captain_b], auth.uid()),
    'You''re a captain for ' || v_name,
    'Toss for first pick, then draft your team.',
    v_id, 'pick-toss'
  );
  return v_id;
end;
$$;

-- Admin removes a match that hasn't finished (wrong captain, called off).
create function public.cricket_delete_match(p_match_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  delete from public.cricket_matches
  where id = p_match_id and team_id = private.my_team_id() and status <> 'finished';
  if not found then raise exception 'not_deletable'; end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- First-pick toss. The SERVER flips. Captain B calls (the admin may call for them).
-- ---------------------------------------------------------------------------

create function public.cricket_first_pick_toss(p_match_id uuid, p_call text)
returns table (landed text, first_pick_side char(1))
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_landed text := case when random() < 0.5 then 'heads' else 'tails' end;
  v_side char(1);
begin
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if not (private.cricket_is_captain(p_match_id, 'B') or private.is_admin()) then
    raise exception 'captain_b_calls' using errcode = '42501';
  end if;
  if p_call is null or p_call not in ('heads', 'tails') then raise exception 'invalid_call'; end if;
  if v_match.status <> 'picking' or v_match.first_pick_side is not null then raise exception 'toss_already_done'; end if;

  v_side := case when v_landed = p_call then 'B' else 'A' end;
  update public.cricket_matches m set first_pick_side = v_side where m.id = p_match_id;

  perform private.send_cricket_push(
    array(select mp.user_id from public.cricket_match_players mp
          where mp.match_id = p_match_id and mp.is_captain and mp.user_id is distinct from auth.uid()),
    initcap(v_landed) || '! ' || private.cricket_side_name(p_match_id, v_side) || ' picks first',
    'The draft for ' || v_match.name || ' is open.',
    p_match_id, 'draft'
  );
  return query select v_landed, v_side;
end;
$$;

-- ---------------------------------------------------------------------------
-- Draft. Only the captain whose turn it is can pick; turns alternate.
-- With an odd pool, the last player is not picked: see cricket_assign_leftover.
-- ---------------------------------------------------------------------------

create function public.cricket_draft_pick(p_match_id uuid, p_user_id uuid)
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
      (select display_name from public.profiles where id = p_user_id) || ' just went to '
        || private.cricket_side_name(p_match_id, v_my_side) || '. ' || v_left || ' left.',
      p_match_id, 'draft'
    );
  end if;
  return (v_picks + 1)::smallint;
end;
$$;

-- Undo: a captain can take back their own pick until the other captain picks
-- (it is still the last pick). Either captain can undo the leftover decision.
-- The admin can undo any last pick. Not once umpires or the toss are done.
create function public.cricket_undo_pick(p_match_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_last public.cricket_match_players;
begin
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if v_match.status not in ('picking', 'ready') or v_match.toss_winner_side is not null
     or exists (select 1 from public.cricket_match_players where match_id = p_match_id and is_umpire) then
    raise exception 'draft_locked';
  end if;

  select * into v_last from public.cricket_match_players
  where match_id = p_match_id and pick_no is not null
  order by pick_no desc limit 1;
  if v_last.user_id is null then raise exception 'nothing_to_undo'; end if;

  if not (private.is_admin()
          or (v_last.side = 'C' and private.cricket_is_captain(p_match_id))
          or private.cricket_is_captain(p_match_id, v_last.side)) then
    raise exception 'only_your_own_last_pick' using errcode = '42501';
  end if;

  delete from public.cricket_match_players where match_id = p_match_id and user_id = v_last.user_id;
  update public.cricket_matches set status = 'picking' where id = p_match_id;
end;
$$;

-- Odd pool: the last player becomes the common player (side 'C', plays for
-- both) or joins the smaller team. Teams are always level at this point, so
-- "smaller" means the side that picked SECOND. Either captain or the admin decides.
create function public.cricket_assign_leftover(p_match_id uuid, p_user_id uuid, p_side char(1))
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_left uuid[];
  v_a integer;
  v_b integer;
  v_smaller char(1);
begin
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if v_match.status <> 'picking' or v_match.first_pick_side is null then raise exception 'not_picking'; end if;
  if not (private.is_admin() or private.cricket_is_captain(p_match_id)) then
    raise exception 'captain_only' using errcode = '42501';
  end if;

  v_left := array(select private.cricket_players_left(p_match_id));
  if cardinality(v_left) <> 1 or v_left[1] is distinct from p_user_id then raise exception 'not_the_leftover'; end if;
  if (select count(*) from public.cricket_match_players where match_id = p_match_id and pick_no is not null) % 2 <> 0 then
    raise exception 'not_the_leftover';  -- even pool: the last pick is a normal pick
  end if;

  select count(*) filter (where side = 'A'), count(*) filter (where side = 'B') into v_a, v_b
  from public.cricket_match_players where match_id = p_match_id;
  v_smaller := case when v_a < v_b then 'A' when v_b < v_a then 'B'
                    when v_match.first_pick_side = 'A' then 'B' else 'A' end;
  if p_side is null or p_side not in ('C', v_smaller) then raise exception 'invalid_side'; end if;

  insert into public.cricket_match_players (match_id, user_id, side, pick_no)
  values (p_match_id, p_user_id, p_side,
          (select coalesce(max(pick_no), 0) + 1 from public.cricket_match_players where match_id = p_match_id));
  update public.cricket_matches set status = 'ready' where id = p_match_id;

  perform private.send_cricket_push(
    private.cricket_team_except_me(p_match_id),
    'Teams are set for ' || v_match.name,
    private.cricket_side_name(p_match_id, 'A') || ' vs ' || private.cricket_side_name(p_match_id, 'B') || '. See who''s on your side.',
    p_match_id, 'teams'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin appoints one umpire per side (a common player can't umpire).
-- Can be changed during the match, e.g. if an umpire's phone dies.
-- ---------------------------------------------------------------------------

create function public.cricket_appoint_umpires(p_match_id uuid, p_umpire_a uuid, p_umpire_b uuid)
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
-- Match toss (server flips; captain B calls), then the winner picks bat or bowl
-- ---------------------------------------------------------------------------

create function public.cricket_match_toss(p_match_id uuid, p_call text)
returns table (landed text, winner_side char(1))
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_landed text := case when random() < 0.5 then 'heads' else 'tails' end;
  v_winner char(1);
begin
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if not (private.cricket_is_captain(p_match_id, 'B') or private.is_admin()) then
    raise exception 'captain_b_calls' using errcode = '42501';
  end if;
  if p_call is null or p_call not in ('heads', 'tails') then raise exception 'invalid_call'; end if;
  if v_match.status <> 'ready' or v_match.toss_winner_side is not null then raise exception 'toss_already_done'; end if;
  if (select count(*) from public.cricket_match_players where match_id = p_match_id and is_umpire) <> 2 then
    raise exception 'umpires_not_set';
  end if;

  v_winner := case when v_landed = p_call then 'B' else 'A' end;
  update public.cricket_matches m set toss_winner_side = v_winner where m.id = p_match_id;
  return query select v_landed, v_winner;
end;
$$;

create function public.cricket_toss_choice(p_match_id uuid, p_choice text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_bats char(1);
begin
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if v_match.status <> 'ready' or v_match.toss_winner_side is null then raise exception 'toss_not_done'; end if;
  if not (private.cricket_is_captain(p_match_id, v_match.toss_winner_side) or private.is_admin()) then
    raise exception 'toss_winner_only' using errcode = '42501';
  end if;
  if p_choice is null or p_choice not in ('bat', 'bowl') then raise exception 'invalid_choice'; end if;

  v_bats := case when p_choice = 'bat' then v_match.toss_winner_side
                 when v_match.toss_winner_side = 'A' then 'B' else 'A' end;
  update public.cricket_matches set batting_first_side = v_bats, status = 'live' where id = p_match_id;

  perform private.send_cricket_push(
    private.cricket_team_except_me(p_match_id),
    v_match.name || ' is live',
    private.cricket_side_name(p_match_id, v_match.toss_winner_side) || ' won the toss and chose to ' || p_choice
      || '. ' || private.cricket_side_name(p_match_id, v_bats) || ' bat first.',
    p_match_id, 'score'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Scoring. Only the on-duty umpire writes; seq must be exactly last + 1, and
-- an exact resend of a stored event returns it (safe offline retries).
-- The 2nd innings opens only after the 1st innings' end_innings event.
-- ---------------------------------------------------------------------------

create function public.cricket_add_event(p_match_id uuid, p_innings smallint, p_seq integer, p_kind text, p_payload jsonb)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_first_ended boolean;
  v_last integer;
  v_id bigint;
  v_runs integer;
  v_wkts integer;
  v_bats char(1);
begin
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if p_innings is null or p_innings not in (1, 2) then raise exception 'invalid_innings'; end if;
  if private.cricket_on_duty_umpire(p_match_id, p_innings) is distinct from auth.uid() then
    raise exception 'on_duty_umpire_only' using errcode = '42501';
  end if;

  select coalesce(max(seq), 0) into v_last from public.cricket_events
  where match_id = p_match_id and innings = p_innings;

  -- Idempotent retry: same seq and same content -> the existing row (checked
  -- before the status checks, so a resend after end_innings still succeeds).
  if p_seq is not null and p_seq <= v_last then
    select id into v_id from public.cricket_events
    where match_id = p_match_id and innings = p_innings and seq = p_seq and kind = p_kind and payload = v_payload;
    if v_id is not null then return v_id; end if;
    raise exception 'seq_conflict';
  end if;
  if p_seq is null or p_seq <> v_last + 1 then raise exception 'seq_gap'; end if;

  if v_match.status not in ('live', 'break') then raise exception 'match_not_live'; end if;
  v_first_ended := exists (select 1 from public.cricket_events
                           where match_id = p_match_id and innings = 1 and kind = 'end_innings');
  if p_innings = 1 and v_first_ended then raise exception 'innings_over'; end if;
  if p_innings = 2 and not v_first_ended then raise exception 'first_innings_not_over'; end if;
  if p_innings = 2 and exists (select 1 from public.cricket_events
                               where match_id = p_match_id and innings = 2 and kind = 'end_innings') then
    raise exception 'innings_over';
  end if;

  -- Light shape checks; the shared engine checks the cricket rules.
  if p_kind is null or p_kind not in ('setup', 'ball', 'new_batter', 'retire', 'new_bowler', 'swap_strike', 'end_innings') then
    raise exception 'invalid_kind';
  end if;
  if jsonb_typeof(v_payload) <> 'object' then raise exception 'invalid_payload'; end if;
  if p_kind = 'ball' and not (
       jsonb_typeof(v_payload -> 'runs') = 'number'
       and (v_payload ->> 'runs')::numeric in (0, 1, 2, 3, 4, 5, 6, 7)
       and coalesce(v_payload ->> 'extra', 'none') in ('none', 'wd', 'nb', 'b')
       and coalesce(jsonb_typeof(v_payload -> 'wicket'), 'null') in ('null', 'object')
     ) then
    raise exception 'invalid_payload';
  end if;

  insert into public.cricket_events (match_id, innings, seq, kind, payload, created_by)
  values (p_match_id, p_innings, p_seq, p_kind, v_payload, auth.uid())
  returning id into v_id;

  update public.cricket_matches set
    last_event_at = now(),
    status = case
      when p_kind = 'end_innings' and p_innings = 1 then 'break'::public.cricket_match_status
      when p_innings = 2 then 'live'::public.cricket_match_status
      else status
    end
  where id = p_match_id;

  if p_kind = 'end_innings' and p_innings = 1 then
    select
      coalesce(sum((e.payload ->> 'runs')::integer + case when e.payload ->> 'extra' in ('wd', 'nb') then 1 else 0 end), 0),
      count(*) filter (where jsonb_typeof(e.payload -> 'wicket') = 'object')
    into v_runs, v_wkts
    from public.cricket_events e
    where e.match_id = p_match_id and e.innings = 1 and e.kind = 'ball';
    v_bats := v_match.batting_first_side;

    perform private.send_cricket_push(
      private.cricket_team_except_me(p_match_id),
      'Innings break · Target ' || (v_runs + 1),
      private.cricket_side_name(p_match_id, v_bats) || ' ' || v_runs || '/' || v_wkts || '. '
        || private.cricket_side_name(p_match_id, case when v_bats = 'A' then 'B' else 'A' end)
        || ' need ' || (v_runs + 1) || ' from ' || (v_match.overs * 6) || ' balls.',
      p_match_id, 'score'
    );
  end if;
  return v_id;
end;
$$;

-- Deletes the last event of an innings. p_seq must be that last seq, so a
-- stale undo can't delete the wrong ball. Undoing the 1st innings' end is
-- allowed until the 2nd innings has started.
create function public.cricket_undo_event(p_match_id uuid, p_innings smallint, p_seq integer)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_kind text;
begin
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if private.cricket_on_duty_umpire(p_match_id, p_innings) is distinct from auth.uid() then
    raise exception 'on_duty_umpire_only' using errcode = '42501';
  end if;
  if v_match.status not in ('live', 'break') then raise exception 'match_not_live'; end if;
  if p_innings = 1 and exists (select 1 from public.cricket_events where match_id = p_match_id and innings = 2) then
    raise exception 'innings_over';
  end if;

  delete from public.cricket_events
  where match_id = p_match_id and innings = p_innings and seq = p_seq
    and seq = (select max(seq) from public.cricket_events where match_id = p_match_id and innings = p_innings)
  returning kind into v_kind;
  if v_kind is null then raise exception 'only_last_event'; end if;

  update public.cricket_matches set
    last_event_at = now(),
    status = case when v_kind = 'end_innings' and p_innings = 1 then 'live'::public.cricket_match_status else status end
  where id = p_match_id;
end;
$$;

-- The 2nd innings' on-duty umpire saves the result the shared engine worked
-- out (the admin can too, e.g. to call a match off). Null winner = tie / no result.
create function public.cricket_finish_match(
  p_match_id uuid, p_winner_side char(1), p_result_text text, p_summary jsonb default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_text text := btrim(coalesce(p_result_text, ''));
begin
  select * into v_match from public.cricket_matches m where m.id = p_match_id for update;
  if v_match.id is null or v_match.team_id is distinct from private.my_team_id() then raise exception 'not_found'; end if;
  if private.cricket_on_duty_umpire(p_match_id, 2::smallint) is distinct from auth.uid() and not private.is_admin() then
    raise exception 'on_duty_umpire_only' using errcode = '42501';
  end if;
  if v_match.status not in ('live', 'break') then raise exception 'match_not_live'; end if;
  if not private.is_admin() and not exists (
    select 1 from public.cricket_events where match_id = p_match_id and innings = 2
  ) then
    raise exception 'second_innings_not_started';
  end if;
  if p_winner_side is not null and p_winner_side not in ('A', 'B') then raise exception 'invalid_side'; end if;
  if char_length(v_text) not between 1 and 120 then raise exception 'invalid_result'; end if;
  if p_summary is not null and jsonb_typeof(p_summary) <> 'object' then raise exception 'invalid_summary'; end if;

  update public.cricket_matches
  set status = 'finished', winner_side = p_winner_side, result_text = v_text, summary = p_summary, last_event_at = now()
  where id = p_match_id;

  perform private.send_cricket_push(private.cricket_team_except_me(p_match_id), v_match.name, v_text, p_match_id, 'score');
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

-- New private functions default to EXECUTE for PUBLIC; lock them down like init did.
revoke execute on function
  private.cricket_my_role(uuid),
  private.cricket_is_captain(uuid, char),
  private.cricket_on_duty_umpire(uuid, smallint),
  private.cricket_players_left(uuid),
  private.cricket_side_name(uuid, char),
  private.send_cricket_push(uuid[], text, text, uuid, text),
  private.cricket_team_except_me(uuid)
from public, anon, authenticated;

revoke execute on function
  public.create_cricket_match(text, timestamptz, smallint, boolean, uuid, uuid),
  public.cricket_delete_match(uuid),
  public.cricket_first_pick_toss(uuid, text),
  public.cricket_draft_pick(uuid, uuid),
  public.cricket_undo_pick(uuid),
  public.cricket_assign_leftover(uuid, uuid, char),
  public.cricket_appoint_umpires(uuid, uuid, uuid),
  public.cricket_match_toss(uuid, text),
  public.cricket_toss_choice(uuid, text),
  public.cricket_add_event(uuid, smallint, integer, text, jsonb),
  public.cricket_undo_event(uuid, smallint, integer),
  public.cricket_finish_match(uuid, char, text, jsonb)
from public, anon;

grant execute on function
  public.create_cricket_match(text, timestamptz, smallint, boolean, uuid, uuid),
  public.cricket_delete_match(uuid),
  public.cricket_first_pick_toss(uuid, text),
  public.cricket_draft_pick(uuid, uuid),
  public.cricket_undo_pick(uuid),
  public.cricket_assign_leftover(uuid, uuid, char),
  public.cricket_appoint_umpires(uuid, uuid, uuid),
  public.cricket_match_toss(uuid, text),
  public.cricket_toss_choice(uuid, text),
  public.cricket_add_event(uuid, smallint, integer, text, jsonb),
  public.cricket_undo_event(uuid, smallint, integer),
  public.cricket_finish_match(uuid, char, text, jsonb)
to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: live draft, live score
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.cricket_matches, public.cricket_match_players, public.cricket_events;
