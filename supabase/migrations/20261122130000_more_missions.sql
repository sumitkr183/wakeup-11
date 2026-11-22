-- Three more wake-up missions: squats (camera), math (typed sums) and photo
-- (point the camera at a spot the member saved, e.g. the bathroom sink).
--
-- Kept in its own migration: a new enum value can't be used in the
-- transaction that adds it. Nothing below uses the new values as literals.

alter type public.wake_mission add value if not exists 'squats';
alter type public.wake_mission add value if not exists 'math';
alter type public.wake_mission add value if not exists 'photo';

alter table public.wakeup_responses
  drop constraint if exists wakeup_responses_awake_method_check;

alter table public.wakeup_responses
  add constraint wakeup_responses_awake_method_check
  check (awake_method in ('button', 'dance', 'sing', 'shake', 'squats', 'math', 'photo', 'backup'));

-- Same signature as before, so grants carry over. Only the method list changes.
create or replace function public.mark_awake(p_wakeup_id uuid, p_method text default null)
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

  if v_method not in ('button', 'dance', 'sing', 'shake', 'squats', 'math', 'photo', 'backup') then
    raise exception 'invalid_mission';
  end if;
  -- Any mission counts (members may swap, e.g. shake when they can't dance),
  -- but a mission wake-up can't be stopped with the plain button.
  if v_mission is not null and v_mission::text <> 'none' and v_method = 'button' then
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
