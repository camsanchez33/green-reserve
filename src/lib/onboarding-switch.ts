// Onboarding v2 (Build 2026-12-03, from Cam: "get rid of what was there before and make it seamless on both
// sides... it shouldn't bounce back and forth"): one setup link from admin, one owner frame at /dashboard/setup,
// one step list (lib/setup-steps), CourseSetup and SetupLink as data. It was built behind this switch;
// Cam turned it ON 2026-12-03 ("Turn it on now", Questions page onb-switch-early), before counter mode, so steps 4-6
// show as Can wait. Turning it back off is this one line.
// Its own file so pages, routes and crons can all read it without importing anything else.
// Plan: lanes/build.md "Onboarding v2 — build plan".
export const SETUP_V2_ON = true;

/** What routes read instead of the constant, so a test can turn v2 on for itself without flipping SETUP_V2_ON
 *  (scripts/setup-link-db-test.ts sets `setupV2Switch.isOn`). Production code never assigns it. */
export const setupV2Switch: { isOn: () => boolean } = { isOn: () => SETUP_V2_ON };
