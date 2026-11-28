-- Finished matches are kept for 30 days, then removed with everything that
-- hangs off them (players, scoring events, guests: all `on delete cascade`).
-- The finish time is last_event_at, which cricket_finish_match sets to now().

create function private.purge_old_cricket_matches()
returns void
language sql security definer set search_path = ''
as $$
  delete from public.cricket_matches
  where status = 'finished'
    and coalesce(last_event_at, starts_at) < now() - interval '30 days';
$$;

revoke all on function private.purge_old_cricket_matches() from public;

-- Daily at 03:00 UTC.
select cron.schedule('purge-old-cricket-matches', '0 3 * * *', $$select private.purge_old_cricket_matches()$$);
