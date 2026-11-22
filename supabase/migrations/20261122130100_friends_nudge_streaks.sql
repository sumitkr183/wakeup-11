-- Friends: nudge a teammate who is still asleep, wake-up streaks, and each
-- member's own history for the Stats tab.

-- ---------------------------------------------------------------------------
-- nudge: any teammate can re-ring someone who hasn't checked in
-- ---------------------------------------------------------------------------

alter table public.wakeup_responses
  add column last_nudged_at timestamptz;

-- Sends the asleep teammate a ring push ("Rohan nudged you"), at most once a
-- minute per person. The push's silent twin restarts the looping alarm on
-- Android, the same as the admin's "ring again".
create function public.nudge(p_wakeup_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_awake_at timestamptz;
  v_last_nudged_at timestamptz;
  v_messages jsonb;
begin
  if p_user_id = auth.uid() then
    raise exception 'cannot_nudge_self';
  end if;

  select wr.awake_at, wr.last_nudged_at
  into v_awake_at, v_last_nudged_at
  from public.wakeup_responses wr
  join public.wakeups w on w.id = wr.wakeup_id
  where wr.wakeup_id = p_wakeup_id
    and wr.user_id = p_user_id
    and w.team_id = private.my_team_id()
    and w.cancelled_at is null
    and w.ring_at <= now()
    and w.ring_at > now() - interval '12 hours';

  if not found then
    raise exception 'wakeup_not_active';
  end if;
  if v_awake_at is not null then
    raise exception 'already_awake';
  end if;
  if v_last_nudged_at is not null and v_last_nudged_at > now() - interval '1 minute' then
    raise exception 'nudge_too_soon';
  end if;

  update public.wakeup_responses
  set last_nudged_at = now()
  where wakeup_id = p_wakeup_id and user_id = p_user_id;

  select display_name into v_name from public.profiles where id = auth.uid();

  select coalesce(jsonb_agg(private.ring_message(
    p_wakeup_id,
    d.push_token,
    coalesce(v_name, 'A teammate') || ' nudged you. Time to get up!'
  )), '[]'::jsonb)
  into v_messages
  from public.devices d
  where d.user_id = p_user_id and d.push_token is not null;

  perform private.send_push(v_messages);
end;
$$;

-- ---------------------------------------------------------------------------
-- team_streaks: wake-ups in a row each teammate made, newest first
-- ---------------------------------------------------------------------------

-- A wake-up that is still ringing (under 30 minutes old, not checked in)
-- doesn't break a streak yet. Cancelled wake-ups are skipped.
create function public.team_streaks()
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
      and (wr.awake_at is not null or w.ring_at < now() - interval '30 minutes')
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

-- ---------------------------------------------------------------------------
-- my_wake_history: this member's recent wake-ups that have started
-- ---------------------------------------------------------------------------

create function public.my_wake_history()
returns table (
  wakeup_id uuid,
  ring_at timestamptz,
  awake_at timestamptz,
  awake_method text,
  mission public.wake_mission,
  mission_level text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select w.id, w.ring_at, wr.awake_at, wr.awake_method, w.mission, w.mission_level
  from public.wakeup_responses wr
  join public.wakeups w on w.id = wr.wakeup_id
  where wr.user_id = auth.uid()
    and w.cancelled_at is null
    and w.ring_at <= now()
  order by w.ring_at desc
  limit 60
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function
  public.nudge(uuid, uuid),
  public.team_streaks(),
  public.my_wake_history()
from public, anon;

grant execute on function
  public.nudge(uuid, uuid),
  public.team_streaks(),
  public.my_wake_history()
to authenticated;
