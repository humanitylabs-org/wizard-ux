/* No agent name on chats for a one-agent owner (wizard-ux issue 2079): read by web/core/chats-inboxrows.js (ibSoloNames:
 * the sender line is left out, the time moves beside the title). Nothing runs here. */
export default function setup(api) {
  return () => {};
}
