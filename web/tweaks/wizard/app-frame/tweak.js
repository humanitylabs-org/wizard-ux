/* One app frame (wizard-ux issue 2544): read by web/core/app-services.js (the header's two fixed action places, an app's
 * own header refused, the shared tab bar) and web/core/appearance-host.js (apps are told through the Appearance context:
 * html[data-wz-frame] in the app). The look is tweak.css. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
