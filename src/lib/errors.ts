// Postgres functions raise short error codes (see supabase/migrations).
// This maps them, and common auth errors, to messages people can act on.
const MESSAGES: Record<string, string> = {
  invalid_invite_code: "That invite code doesn't match any team. Check it with your admin.",
  already_in_team: 'This phone already belongs to a team.',
  invalid_phone: 'Enter a valid phone number, for example +91 98765 43210.',
  admin_cannot_leave: "The admin can't leave the team.",
  invalid_timezone: "Couldn't read your phone's time zone. Try again.",
  admin_only: 'Only the team admin can do that.',
  ring_time_in_past: 'Pick a time at least a minute from now.',
  ring_time_too_far: 'Wake-ups can be scheduled up to 30 days ahead.',
  duplicate_wakeup: 'There is already a wake-up at that time.',
  invalid_members: 'Someone you picked is no longer on the team. Pick again.',
  wakeup_not_cancellable: 'This wake-up has already started or was cancelled.',
  wakeup_not_active: 'This wake-up is not active right now.',
  not_in_team: 'Join a team first.',
  invalid_mission: "That wake-up mission isn't supported.",
  cannot_nudge_self: "You can't nudge yourself.",
  already_awake: 'They are already up.',
  nudge_too_soon: 'You just nudged them. Try again in a minute.',
  mission_required:'Finish the wake-up mission to stop this alarm. Update the app if you don’t see it.',
  // Cricket
  not_found: 'This match no longer exists.',
  captains_must_differ: 'Pick two different captains.',
  captain_not_in_team: 'A captain you picked is no longer on the team.',
  invalid_overs: 'Overs must be between 1 and 50.',
  invalid_name: 'Give the match a name (2 to 60 characters).',
  invalid_start_time: 'Pick a start time in the next 60 days.',
  not_deletable: 'A finished match can’t be deleted.',
  captain_b_calls: 'The second captain calls the toss.',
  captain_only: 'Only the captains can do that.',
  invalid_call: 'Call heads or tails.',
  toss_already_done: 'The coin has already been tossed.',
  not_picking: 'The draft isn’t open right now.',
  not_your_turn: 'It’s the other captain’s pick.',
  player_not_available: 'That player has already been picked.',
  leftover_choice: 'One player is left: make them the common player or give them to a team.',
  draft_locked: 'Teams are locked once umpires or the toss are set.',
  nothing_to_undo: 'There’s no pick to undo.',
  only_your_own_last_pick: 'You can only undo your own pick, before the other captain picks.',
  not_the_leftover: 'That player isn’t the one left over.',
  invalid_side: 'Pick a team for them.',
  teams_not_ready: 'Finish picking the teams first.',
  umpire_must_be_on_that_side: 'Pick one umpire from each team.',
  umpires_not_set: 'The admin needs to appoint the umpires before the toss.',
  toss_not_done: 'Toss the coin first.',
  toss_winner_only: 'Only the captain who won the toss chooses.',
  invalid_choice: 'Choose bat or bowl.',
  on_duty_umpire_only: 'Only the umpire on duty can score.',
  match_not_live: 'This match isn’t being played right now.',
  innings_over: 'This innings is already over.',
  first_innings_not_over: 'The first innings isn’t over yet.',
  seq_gap: 'Some balls didn’t reach the server yet. They’ll send in order.',
  seq_conflict: 'The score changed on another phone. Pull to refresh.',
  only_last_event: 'Only the last ball can be undone.',
  second_innings_not_started: 'The second innings hasn’t started yet.',
  invalid_result: 'The result couldn’t be saved. Try again.',
  invalid_guest_name: 'Give the guest a name (up to 40 characters).',
  too_many_guests: 'A match can have up to 30 guests.',
  guest_already_picked: 'That guest is already on a team. Undo the pick first.',
  guest_not_found: 'That guest was already removed.',
  umpire_needs_app: 'Umpires score on their phone, so pick teammates who have the app.',
};

function extractMessage(error: unknown): string | null {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const { message } = error as { message: unknown };
    if (typeof message === 'string') return message;
  }
  return null;
}

export function getErrorMessage(error: unknown): string {
  const raw = extractMessage(error);
  if (!raw) return 'Something went wrong. Try again.';

  const known = MESSAGES[raw.trim()];
  if (known) return known;

  if (/network request failed|failed to fetch/i.test(raw)) {
    return "Can't reach the server. Check your connection and try again.";
  }
  if (/anonymous sign-ins are disabled/i.test(raw)) {
    return 'Sign-up is turned off on the server. Ask your admin to enable anonymous sign-ins in Supabase.';
  }
  if (/rate limit/i.test(raw)) {
    return 'Too many attempts. Wait a minute and try again.';
  }
  return raw;
}
