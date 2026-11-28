-- Only the team admin flips the coin (first-pick toss and match toss).
-- Captain B still "calls" heads/tails, but the admin enters it and flips.
-- `create or replace` keeps the existing grants.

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

create or replace function public.cricket_match_toss(p_match_id uuid, p_call text)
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
  if not private.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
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
