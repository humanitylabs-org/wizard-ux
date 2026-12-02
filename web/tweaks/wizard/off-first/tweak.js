/* Switches that are off first (wizard-ux issue 2287): read by web/core/settings.js (offFirst, tweakRows), which lists
 * the Try new features switches that are off above the ones that are on. Nothing runs here. */
export default function setup(api) {
  return () => {};
}
