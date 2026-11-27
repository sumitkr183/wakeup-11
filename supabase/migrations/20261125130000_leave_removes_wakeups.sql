-- Leaving the team also tidies up wake-ups.
--
-- Deleting the profile already removes the member's responses (cascade), so
-- they drop out of every wake-up and their phone gets no more pushes. On top
-- of that:
-- - they're taken off the "picked people" list of wake-ups set for them, and
-- - a wake-up nobody is left in (e.g. set only for them) is cancelled, so the
--   admin doesn't see an empty "0/0" alarm.

create or replace function public.leave_team()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_team_id uuid := private.my_team_id();
begin
  if v_team_id is null then
    raise exception 'not_in_team' using errcode = '42501';
  end if;
  if private.is_admin() then
    raise exception 'admin_cannot_leave';
  end if;

  delete from public.profiles where id = v_user;

  -- Nobody left to wake: cancel it. Runs after the delete, so the cancel push
  -- (sent to the remaining people) goes to no one.
  update public.wakeups w
  set cancelled_at = now()
  where w.team_id = v_team_id
    and w.cancelled_at is null
    and not exists (select 1 from public.wakeup_responses wr where wr.wakeup_id = w.id);

  update public.wakeups w
  set target_user_ids = array_remove(w.target_user_ids, v_user)
  where w.team_id = v_team_id
    and v_user = any(w.target_user_ids)
    and cardinality(w.target_user_ids) > 1;
end;
$$;
