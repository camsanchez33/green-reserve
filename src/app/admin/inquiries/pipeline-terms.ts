// Pipeline (Cam 2026-12-05): the stage names and what each empty stage says to do next. Pure.
export type Stage = 'talking' | 'setup' | 'ready';
export const STAGES: { key: Stage; label: string }[] = [
  { key: 'talking', label: 'Talking' },
  { key: 'setup', label: 'Setting up' },
  { key: 'ready', label: 'Ready to go live' },
];
export const EMPTY: Record<Stage, string> = {
  talking: 'None in talks. Add a course with the plus.',
  setup: 'None setting up. Open a course that said yes and create it.',
  ready: 'None ready. An owner asks to go live from their setup.',
};
export const NO_CALLS = 'No calls booked. Send a course your Cal.com link.';
/** A read failed, so the list may be short: says which part. */
export const PARTIAL = (m: { talking: boolean; setup: boolean }) =>
  m.talking && m.setup ? 'Some courses in talks and in setup didn’t load.' : m.talking ? 'Some courses in talks didn’t load.' : 'Some courses in setup didn’t load.';
export const NOTHING = (canWrite: boolean) => (canWrite ? 'Nothing in the pipeline. Add a course with the plus.' : 'Nothing in the pipeline. A manager adds courses.');
