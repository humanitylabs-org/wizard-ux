/* Secure credential cards (secret-drop#3). The card is core (web/core/secret-request.js) and shows while this switch is
 * on; the Agent Service (server/secret-requests.mjs) reads the same switch and offers agents no card while it is off. */
export default function setup(api) {
  return () => {};
}
