/* Chats and Messenger as a matched pair (wizard-ux issue 2088): read by web/core/experience.js (catalog `bundles`: the
 * TG style Chats switches load with this one) and by Messenger (humanitylabs-org/wizard-messenger static/unified.js,
 * which reads this id on the Wizard page around it). The pair's few shared touches are in tweak.css. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
