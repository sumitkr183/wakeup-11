-- Cricket draft fixes.
--
-- 1. A late guest added after the odd-pool leftover was assigned reopened the
--    draft with the turn order off by one: the leftover's pick_no made the pick
--    count odd, so the side that just got the leftover picked again (e.g. 2 v 4).
--    Now reopening the draft also takes back the leftover decision: the leftover
--    goes back in the pool next to the new guest and the draft carries on in turn.
--    A normal draft always ends on an even number of picks (an odd pool's last
--    player can only go through cricket_assign_leftover), so an odd count when
--    the match is 'ready' means the last pick is the leftover.
--
-- 2. If every guest was removed before the first-pick toss, the toss left the
--    match 'picking' with nobody to pick, and nothing could move it on. The toss
--    now finishes the draft straight away when the pool is empty.
--
-- 3. Removing a guest didn't reach other phones: realtime doesn't deliver
--    filtered DELETEs, and the match row often wasn't touched. It is now, so
--    the match subscription refetches.
--
-- `create or replace` keeps the existing grants.

create or replace function public.cricket_add_guest(p_match_id uuid, p_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_match public.cricket_matches;
  v_name text := private.cricket_clean_guest_name(p_name);
  v_id uuid;
  v_picks integer;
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
    select count(*) into v_picks from public.cricket_match_players
    where match_id = p_match_id and pick_no is not null;
    if v_picks % 2 = 1 then
      -- Take back the leftover decision (see the header).
      delete from public.cricket_match_players
      where match_id = p_match_id
        and pick_no = (select max(pick_no) from public.cricket_match_players where match_id = p_match_id);
    end if;
    update public.cricket_matches set status = 'picking' where id = p_match_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.cricket_remove_guest(p_match_id uuid, p_guest_id uuid)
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

  -- That guest was the last one left to pick: the draft is complete. Otherwise
  -- touch the row anyway, so phones watching the match hear about the removal.
  update public.cricket_matches
  set status = case
    when v_match.status = 'picking' and v_match.first_pick_side is not null
         and not exists (select 1 from private.cricket_players_left(p_match_id))
    then 'ready'::public.cricket_match_status
    else status
  end
  where id = p_match_id;
end;
$$;

create or replace function public.cricket_first_pick_toss(p_match_id uuid, p_call text)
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
  if not private.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  if p_call is null or p_call not in ('heads', 'tails') then raise exception 'invalid_call'; end if;
  if v_match.status <> 'picking' or v_match.first_pick_side is not null then raise exception 'toss_already_done'; end if;

  v_side := case when v_landed = p_call then 'B' else 'A' end;

  -- Nobody to pick (e.g. every guest removed): the captains are the teams.
  if not exists (select 1 from private.cricket_players_left(p_match_id)) then
    update public.cricket_matches m set first_pick_side = v_side, status = 'ready' where m.id = p_match_id;
    perform private.send_cricket_push(
      private.cricket_team_except_me(p_match_id),
      'Teams are set for ' || v_match.name,
      private.cricket_side_name(p_match_id, 'A') || ' vs ' || private.cricket_side_name(p_match_id, 'B') || '. See who''s on your side.',
      p_match_id, 'teams'
    );
    return query select v_landed, v_side;
    return;
  end if;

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
