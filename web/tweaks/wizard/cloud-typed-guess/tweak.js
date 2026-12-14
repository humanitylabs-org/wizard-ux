/* Tinfoil sorts what you type (wizard-agent-service issue 949, DECISIONS #118): a cloud switch, off until you turn it on yourself. The
 * Agent Service reads it from your Look file and only then sends each first message you type in a new chat to the fast router model. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
