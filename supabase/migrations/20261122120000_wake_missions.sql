-- Wake-up missions.
--
-- The admin picks a mission per wake-up (dance, sing or shake) and a level.
-- The alarm keeps ringing until the member finishes it on their phone. The
-- detection runs on the phone (camera / mic / motion sensors); nothing is
-- uploaded. The server records HOW each member stopped the alarm, so the
-- admin can see "danced", "sang", "shook" or "used the backup phrase".
--
-- `mark_awake` now takes the method. For a wake-up with a mission it refuses
-- a plain button check-in, so an old app version can't skip the mission.

create type public.wake_mission as enum ('none', 'dance', 'sing', 'shake');

alter table public.wakeups
  add column mission public.wake_mission not null default 'none',
  add column mission_level text not null default 'normal'
    check (mission_level in ('easy', 'normal', 'hard'));

alter table public.wakeup_responses
  add column awake_method text
    check (awake_method in ('button', 'dance', 'sing', 'shake', 'backup'));

-- ---------------------------------------------------------------------------
-- schedule_wakeup: + mission, level
-- ---------------------------------------------------------------------------

drop function public.schedule_wakeup(timestamptz, text);

create function public.schedule_wakeup(
  p_ring_at timestamptz,
  p_message text,
  p_mission public.wake_mission default 'none',
  p_mission_level text default 'normal'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team_id uuid := private.my_team_id();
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
  if exists (
    select 1 from public.wakeups
    where team_id = v_team_id and ring_at = p_ring_at and cancelled_at is null
  ) then
    raise exception 'duplicate_wakeup';
  end if;

  insert into public.wakeups (team_id, ring_at, message, created_by, mission, mission_level)
  values (
    v_team_id,
    p_ring_at,
    btrim(coalesce(p_message, '')),
    auth.uid(),
    coalesce(p_mission, 'none'),
    coalesce(p_mission_level, 'normal')
  )
  returning id into v_wakeup_id;

  return v_wakeup_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- mark_awake: + how the member stopped the alarm
-- ---------------------------------------------------------------------------

drop function public.mark_awake(uuid);

create function public.mark_awake(p_wakeup_id uuid, p_method text default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mission public.wake_mission;
  v_method text := coalesce(p_method, 'button');
  v_awake_at timestamptz;
begin
  select w.mission into v_mission
  from public.wakeups w
  where w.id = p_wakeup_id;

  if v_method not in ('button', 'dance', 'sing', 'shake', 'backup') then
    raise exception 'invalid_mission';
  end if;
  -- Any mission counts (members may swap, e.g. sing when they can't dance),
  -- but a mission wake-up can't be stopped with the plain button.
  if v_mission is not null and v_mission <> 'none' and v_method = 'button' then
    raise exception 'mission_required';
  end if;

  update public.wakeup_responses wr
  set awake_at = coalesce(wr.awake_at, now()),
      awake_method = coalesce(wr.awake_method, v_method)
  from public.wakeups w
  where wr.wakeup_id = p_wakeup_id
    and wr.user_id = auth.uid()
    and w.id = wr.wakeup_id
    and w.cancelled_at is null
    and now() >= w.ring_at - interval '30 minutes'
  returning wr.awake_at into v_awake_at;

  if v_awake_at is null then
    raise exception 'wakeup_not_active';
  end if;
  return v_awake_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Read helpers: return the new columns
-- ---------------------------------------------------------------------------

drop function public.my_pending_wakeups();

create function public.my_pending_wakeups()
returns table (
  id uuid,
  ring_at timestamptz,
  message text,
  alarm_set_at timestamptz,
  mission public.wake_mission,
  mission_level text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select w.id, w.ring_at, w.message, wr.alarm_set_at, w.mission, w.mission_level
  from public.wakeup_responses wr
  join public.wakeups w on w.id = wr.wakeup_id
  where wr.user_id = auth.uid()
    and wr.awake_at is null
    and w.cancelled_at is null
    and w.ring_at > now() - interval '30 minutes'
  order by w.ring_at
  limit 10
$$;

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
  mission_level text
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
    w.mission_level
  from public.wakeups w
  left join public.wakeup_responses wr on wr.wakeup_id = w.id
  where w.cancelled_at is null
    and w.ring_at > now() - interval '12 hours'
  group by w.id
  order by w.ring_at
  limit 20
$$;

drop function public.wakeup_status(uuid);

create function public.wakeup_status(p_wakeup_id uuid)
returns table (
  user_id uuid,
  display_name text,
  alarm_set_at timestamptz,
  awake_at timestamptz,
  push_count integer,
  last_push_at timestamptz,
  awake_method text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.display_name, wr.alarm_set_at, wr.awake_at, wr.push_count, wr.last_push_at, wr.awake_method
  from public.wakeup_responses wr
  join public.profiles p on p.id = wr.user_id
  where wr.wakeup_id = p_wakeup_id
  order by wr.awake_at nulls first, p.display_name
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  public.schedule_wakeup(timestamptz, text, public.wake_mission, text),
  public.mark_awake(uuid, text),
  public.my_pending_wakeups(),
  public.team_wakeups(),
  public.wakeup_status(uuid)
from public, anon;

grant execute on function
  public.schedule_wakeup(timestamptz, text, public.wake_mission, text),
  public.mark_awake(uuid, text),
  public.my_pending_wakeups(),
  public.team_wakeups(),
  public.wakeup_status(uuid)
to authenticated;
