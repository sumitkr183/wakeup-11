// Set when someone finishes sign-up, so the app opens the "Make sure it
// actually rings" setup once (step 2 of 2) right after they land on Alarms.

const KEY = 'wakeup11.needsSetup';

export function markSetupNeeded(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // Storage unavailable: the permission banner on Alarms still leads there.
  }
}

/** True once; clears the flag. */
export function consumeSetupNeeded(): boolean {
  try {
    if (localStorage.getItem(KEY) !== '1') return false;
    localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
