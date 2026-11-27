-- "Who rings": the admin can set a wake-up for the whole team or for picked
-- people only.
--
-- `wakeups.target_user_ids` is null for the whole team (new joiners are added
-- to it, as before) and the picked members otherwise (new joiners are not).
-- Only the people a wake-up is for get a response row, the alarm and the push.

alter table public.wakeups
  add column target_user_ids uuid[]
    check (target_user_ids is null or cardinality(target_user_ids) > 0);

-- ---------------------------------------------------------------------------
-- Pushes go to a list of people, not the whole team
-- ---------------------------------------------------------------------------

create function private.send_sync_push_to(p_user_ids uuid[], p_title text, p_body text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  perform private.send_push((
    select coalesce(jsonb_agg(jsonb_build_object(
      'to', d.push_token,
      'title', p_title,
      'body', p_body,
      'sound', 'default',
      'channelId', 'wakeup-updates',
      'priority', 'high',
      'data', jsonb_build_object('type', 'sync')
    )), '[]'::jsonb)
    from public.devices d
    where d.user_id = any(p_user_ids)
      and d.push_token is not null
  ));
end;
$$;

revoke execute on function private.send_sync_push_to(uuid[], text, text) from public, anon, authenticated;

create or replace function private.on_wakeup_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipients uuid[];
begin
  insert into public.wakeup_responses (wakeup_id, user_id, team_id)
  select new.id, p.id, new.team_id
  from public.profiles p
  where p.team_id = new.team_id
    and (new.target_user_ids is null or p.id = any(new.target_user_ids));

  select coalesce(array_agg(wr.user_id), '{}')
  into v_recipients
  from public.wakeup_responses wr
  where wr.wakeup_id = new.id
    and wr.user_id is distinct from new.created_by;

  perform private.send_sync_push_to(
    v_recipients,
    'New wake-up scheduled',
    'Open the app to set your alarm for ' || private.format_ring_time(new.ring_at, new.team_id)
  );
  return null;
end;
$$;

create or replace function private.on_wakeup_cancelled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.send_sync_push_to(
    (select coalesce(array_agg(wr.user_id), '{}') from public.wakeup_responses wr where wr.wakeup_id = new.id),
    'Wake-up cancelled',
    'The ' || private.format_ring_time(new.ring_at, new.team_id)
      || ' wake-up was cancelled. Open the app to remove the alarm.'
  );
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- schedule_wakeup: + p_user_ids (null = whole team)
-- ---------------------------------------------------------------------------

drop function public.schedule_wakeup(timestamptz, text, public.wake_mission, text);

create function public.schedule_wakeup(
  p_ring_at timestamptz,
  p_message text,
  p_mission public.wake_mission default 'none',
  p_mission_level text default 'normal',
  p_user_ids uuid[] default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team_id uuid := private.my_team_id();
  v_targets uuid[];
  v_wakeup_id uuid;
begin
  if not private.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  if p_ring_at < now() + interval '1 minute' then
    raise exception 'ring_time_in_past';
  end if;
  if p_ring_at > now() + interval '30 days' then
    raise exception 'ring_time_too_far';
  end if;
  if coalesce(p_mission_level, 'normal') not in ('easy', 'normal', 'hard') then
    raise exception 'invalid_mission';
  end if;

  if p_user_ids is not null then
    -- Only people on this team, each once.
    select array_agg(distinct p.id)
    into v_targets
    from public.profiles p
    where p.team_id = v_team_id
      and p.id = any(p_user_ids);

    if v_targets is null or cardinality(v_targets) <> cardinality(array(select distinct unnest(p_user_ids))) then
      raise exception 'invalid_members';
    end if;
  end if;

  if exists (
    select 1 from public.wakeups
    where team_id = v_team_id and ring_at = p_ring_at and cancelled_at is null
  ) then
    raise exception 'duplicate_wakeup';
  end if;

  insert into public.wakeups (team_id, ring_at, message, created_by, mission, mission_level, target_user_ids)
  values (
    v_team_id,
    p_ring_at,
    btrim(coalesce(p_message, '')),
    auth.uid(),
    coalesce(p_mission, 'none'),
    coalesce(p_mission_level, 'normal'),
    v_targets
  )
  returning id into v_wakeup_id;

  return v_wakeup_id;
end;
$$;

revoke execute on function public.schedule_wakeup(timestamptz, text, public.wake_mission, text, uuid[]) from public, anon;
grant execute on function public.schedule_wakeup(timestamptz, text, public.wake_mission, text, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- join_team: new joiners only get whole-team wake-ups
-- ---------------------------------------------------------------------------

create or replace function public.join_team(p_invite_code text, p_display_name text, p_phone text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_phone text := private.normalize_phone(p_phone);
  v_team_id uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles where id = v_user) then
    raise exception 'already_in_team';
  end if;
  if v_phone is null then
    raise exception 'invalid_phone';
  end if;

  select id into v_team_id
  from public.teams
  where invite_code = upper(btrim(p_invite_code));

  if v_team_id is null then
    raise exception 'invalid_invite_code';
  end if;

  insert into public.profiles (id, team_id, display_name, phone, role)
  values (v_user, v_team_id, btrim(p_display_name), v_phone, 'member');

  -- Include the new member in whole-team wake-ups that are already scheduled.
  insert into public.wakeup_responses (wakeup_id, user_id, team_id)
  select w.id, v_user, w.team_id
  from public.wakeups w
  where w.team_id = v_team_id
    and w.cancelled_at is null
    and w.target_user_ids is null
    and w.ring_at > now();

  return v_team_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- team_wakeups: + everyone, member_names (for "Whole team (6)" or "Aman, Priya")
-- ---------------------------------------------------------------------------

drop function public.team_wakeups();

create function public.team_wakeups()
returns table (
  id uuid,
  ring_at timestamptz,
  message text,
  member_count integer,
  alarm_set_count integer,
  awake_count integer,
  mission public.wake_mission,
  mission_level text,
  everyone boolean,
  member_names text[]
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    w.id,
    w.ring_at,
    w.message,
    count(wr.user_id)::integer,
    count(wr.alarm_set_at)::integer,
    count(wr.awake_at)::integer,
    w.mission,
    w.mission_level,
    w.target_user_ids is null,
    coalesce(array_agg(p.display_name order by p.display_name) filter (where p.id is not null), '{}')
  from public.wakeups w
  left join public.wakeup_responses wr on wr.wakeup_id = w.id
  left join public.profiles p on p.id = wr.user_id
  where w.cancelled_at is null
    and w.ring_at > now() - interval '12 hours'
  group by w.id
  order by w.ring_at
  limit 20
$$;

revoke execute on function public.team_wakeups() from public, anon;
grant execute on function public.team_wakeups() to authenticated;
