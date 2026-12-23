/* Accent reply buttons (humanitylabs-org/wizard-ux#3231): the look is in tweak.css. The recommended button is marked by
 * web/core/chat-kit.js buttonGroups (`primary: true` -> `pri`) and web/core/action-cards.js (class `pri`), on for
 * everyone and unstyled while this switch is off. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
