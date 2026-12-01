/* Pick one where switches clash (wizard-ux issue 2269): read by web/core/experience.js (choicesOn, choose) and
 * web/core/settings.js (choiceRow), with the groups in tweaks/catalog.json `choices` and each member's manifest `choice`;
 * web/core/look-sync.js keeps one member of each group on in the shared set. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
