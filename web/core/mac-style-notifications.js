/* wizard/mac-style-notifications (wizard-ux#2528), built into the shell (core/core-features.json). The work is in
 * core/notify.js and core/notify.css, which follow the switch on <html data-tweaks>, so they also hold on the first frame
 * before this module loads. The tweak loader needs a module to count a core feature as on: this is it. */
export default function setup() { return () => {}; }
