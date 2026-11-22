-- Wake killed apps so they can set their alarms.
--
-- A push with a title/body is shown by the OS and runs no app code while the
-- app is killed. So a teammate who had swiped the app away never scheduled the
-- local alarm for a new wake-up, and at ring time only heard one notification
-- sound instead of the looping alarm.
--
-- Every visible message now also gets a silent, data-only twin (no title,
-- body or channelId) marked `headless: true`. Android delivers it to the app's
-- background task (src/features/alarm/background-task.ts) even when the app is
-- killed. The visible message stays as the fallback (iOS, Doze, force stop).

create or replace function private.send_push(p_messages jsonb)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_all jsonb;
  v_total integer;
  v_offset integer := 0;
begin
  select coalesce(jsonb_agg(x.message order by x.idx, x.twin), '[]'::jsonb)
  into v_all
  from (
    select m.message, m.idx, 0 as twin
    from jsonb_array_elements(coalesce(p_messages, '[]'::jsonb)) with ordinality as m(message, idx)
    union all
    select
      jsonb_strip_nulls(jsonb_build_object(
        'to', m.message -> 'to',
        'contentAvailable', true,
        'priority', 'high',
        'ttl', m.message -> 'ttl',
        -- Not `title`/`body`: expo-notifications would display those itself.
        'data', (m.message -> 'data')
          || jsonb_build_object('headless', true, 'alarmBody', m.message ->> 'body')
      )),
      m.idx,
      1 as twin
    from jsonb_array_elements(coalesce(p_messages, '[]'::jsonb)) with ordinality as m(message, idx)
    where jsonb_typeof(m.message -> 'data') = 'object'
  ) x;

  v_total := jsonb_array_length(v_all);
  while v_offset < v_total loop
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := (
        select jsonb_agg(m.message order by m.idx)
        from jsonb_array_elements(v_all) with ordinality as m(message, idx)
        where m.idx > v_offset and m.idx <= v_offset + 100
      ),
      headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb
    );
    v_offset := v_offset + 100;
  end loop;
end;
$$;

revoke execute on function private.send_push(jsonb) from public, anon, authenticated;
