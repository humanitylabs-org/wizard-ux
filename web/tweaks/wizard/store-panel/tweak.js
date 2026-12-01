/* App Store as a panel (wizard-ux issue 2234): read by web/app-cards.js (WizCore.storePanel: Get apps and the App Store
 * row open the store in the shell's slide-up sheet, core/links.js popup) and web/app-search.js (the store's Open and
 * app-settings messages from that panel). Nothing runs here; tweak.css draws the panel from the skin's tokens. */
export default function setup(api) {
  return () => {};
}
