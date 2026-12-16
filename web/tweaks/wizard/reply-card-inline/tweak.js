/* Link card inside the reply (humanitylabs-org/wizard-ux#3036): read by web/core/bound-view.js peekCard, which draws
 * the card in the latest reply instead of at the chat's top right; its look is in web/core/link-peek.css
 * ([data-inline]). Nothing runs here. */
export default function setup(api) {
  return () => {};
}
