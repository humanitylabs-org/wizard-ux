/* Inbox: the 3 things that matter now (wizard-agent-service issue 771, wizard-ux issue 2195): the box ranks what waits
 * for you, sends at most one "N things need your attention" ping an hour and caps urgent interrupts at 2 an hour. */
export default function setup(api) {
  // Box-side switch: the Agent Service (server/attention-triage.mjs) reads it from the Look file; nothing runs here yet.
  return () => {};
}
