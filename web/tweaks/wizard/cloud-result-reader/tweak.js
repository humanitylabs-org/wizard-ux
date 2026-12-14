/* Tinfoil files finished background tasks (wizard-agent-service issue 949, DECISIONS #118): a cloud switch, off until you turn it on yourself. The
 * Agent Service reads it from your Look file and only then sends the end of every finished background task reply (it can quote mail, notes or meetings) and its run facts to the fast router model. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
