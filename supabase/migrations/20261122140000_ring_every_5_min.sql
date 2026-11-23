-- Keep ringing every 5 minutes until the mission is done.
--
-- Before: the phone rang at T, T+3, T+6, T+9 and the server sent at most 4
-- backup pushes until T+30. After T+30 my_pending_wakeups dropped the wake-up,
-- so the next sync even cancelled alarms still left on the phone.
--
-- Now (keep in sync with src/features/alarm/constants.ts):
--   * The phone arms a ring every 5 minutes from T to T+115 (2-hour window).
--     They're all local alarms, so they ring offline and with the app closed.
--   * The server sends backup pushes inside the same window:
--       - every 5 minutes from T, to phones that never confirmed an alarm;
--       - every 15 minutes from T+15, to everyone else still asleep (in case
--         the phone dropped its local alarms, e.g. after a force stop).
--   * mark_awake takes the time the mission was actually finished, so a
--     check-in made offline and sent later still shows the real wake time.

-- ---------------------------------------------------------------------------
-- my_pending_wakeups: keep a wake-up for the whole ring window
-- ---------------------------------------------------------------------------

create or replace function public.my_pending_wakeups()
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
    and w.ring_at > now() - interval '120 minutes'
  order by w.ring_at
  limit 10
$$;

-- ---------------------------------------------------------------------------
-- mark_awake: + when the mission was finished (for offline check-ins)
-- ---------------------------------------------------------------------------

drop function public.mark_awake(uuid, text);

create function public.mark_awake(
  p_wakeup_id uuid,
  p_method text default null,
  p_awake_at timestamptz default null
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mission public.wake_mission;
  v_ring_at timestamptz;
  v_method text := coalesce(p_method, 'button');
  v_awake_at timestamptz;
begin
  select w.mission, w.ring_at into v_mission, v_ring_at
  from public.wakeups w
  where w.id = p_wakeup_id;

  if v_method not in ('button', 'dance', 'sing', 'shake', 'squats', 'math', 'photo', 'backup') then
    raise exception 'invalid_mission';
  end if;
  -- Any mission counts (members may swap), but a mission wake-up can't be
  -- stopped with the plain button.
  if v_mission is not null and v_mission::text <> 'none' and v_method = 'button' then
    raise exception 'mission_required';
  end if;

  update public.wakeup_responses wr
  set awake_at = coalesce(
        wr.awake_at,
        -- The phone's clock, kept between the start of the check-in window and now.
        least(now(), greatest(coalesce(p_awake_at, now()), v_ring_at - interval '30 minutes'))
      ),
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

revoke execute on function public.mark_awake(uuid, text, timestamptz) from public, anon;
grant execute on function public.mark_awake(uuid, text, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Backup pushes, every minute (cron job 'dispatch-due-rings' is unchanged)
-- ---------------------------------------------------------------------------

create or replace function private.dispatch_due_rings()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_messages jsonb;
begin
  with due as (
    update public.wakeup_responses wr
    set push_count = wr.push_count + 1,
        last_push_at = now()
    from public.wakeups w
    where w.id = wr.wakeup_id
      and w.cancelled_at is null
      and wr.awake_at is null
      and now() < w.ring_at + interval '120 minutes'
      and (
        -- No alarm on the phone: the push is the alarm. Every 5 minutes from T.
        (
          wr.alarm_set_at is null
          and now() >= w.ring_at
          and (wr.last_push_at is null or wr.last_push_at <= now() - interval '290 seconds')
        )
        or
        -- The phone rings on its own every 5 minutes; this is only a safety net.
        (
          wr.alarm_set_at is not null
          and now() >= w.ring_at + interval '15 minutes'
          and (wr.last_push_at is null or wr.last_push_at <= now() - interval '890 seconds')
        )
      )
    returning wr.wakeup_id, wr.user_id
  )
  select coalesce(jsonb_agg(private.ring_message(w.id, d.push_token, w.message)), '[]'::jsonb)
  into v_messages
  from due
  join public.devices d on d.user_id = due.user_id and d.push_token is not null
  join public.wakeups w on w.id = due.wakeup_id;

  perform private.send_push(v_messages);
end;
$$;

-- ---------------------------------------------------------------------------
-- team_streaks: a wake-up still inside its ring window doesn't break a streak
-- ---------------------------------------------------------------------------

create or replace function public.team_streaks()
returns table (user_id uuid, streak integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with history as (
    select
      wr.user_id,
      wr.awake_at,
      row_number() over (partition by wr.user_id order by w.ring_at desc) as rn
    from public.wakeup_responses wr
    join public.wakeups w on w.id = wr.wakeup_id
    where w.team_id = private.my_team_id()
      and w.cancelled_at is null
      and w.ring_at <= now()
      and w.ring_at > now() - interval '365 days'
      and (wr.awake_at is not null or w.ring_at < now() - interval '120 minutes')
  ),
  summary as (
    select
      h.user_id,
      min(h.rn) filter (where h.awake_at is null) as first_miss,
      count(*) as total
    from history h
    group by h.user_id
  )
  select
    p.id,
    coalesce(case when s.first_miss is null then s.total else s.first_miss - 1 end, 0)::integer
  from public.profiles p
  left join summary s on s.user_id = p.id
  where p.team_id = private.my_team_id()
$$;
