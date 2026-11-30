// صيدليتي — برنامج المطوّر: public settings only. Both values are MEANT to be public (the publishable key only
// reaches what RLS allows; every table here is locked to the one developer account with MFA). Never put a
// service_role key, a private signing key or a passphrase in this repository.
export const SUPABASE_URL = "https://jdyjgwotsayajmvnrqip.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_DFN7Q8cV2__1ZmhULUN7BA_0A0o3YIp";
export const FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`;
export const APP_VERSION = "1.0.0";
/** Keys unlock for this long without a touch, and lock this long after the app goes to the background. */
export const IDLE_LOCK_MS = 5 * 60 * 1000;
export const HIDDEN_LOCK_MS = 60 * 1000;
/** Refuse to sign when the phone clock is this far from the server clock. */
export const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000;
/** «قرب ينتهي» = this many days or fewer left. */
export const EXPIRING_SOON_DAYS = 15;
