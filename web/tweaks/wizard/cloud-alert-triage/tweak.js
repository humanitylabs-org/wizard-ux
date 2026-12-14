/* Tinfoil decides borderline alerts (wizard-agent-service issue 949, DECISIONS #118): a cloud switch, off until you turn it on yourself. The
 * Agent Service reads it from your Look file and only then sends borderline incoming app alerts: title, sender and a short snippet (e.g. a new mail) to the fast router model. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
