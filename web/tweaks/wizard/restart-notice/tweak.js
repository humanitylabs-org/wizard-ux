export default function setup(api) {
  // The work is in web/core/status.js (the connection pill), the only place that reads this switch; web/core/reach.js
  // hands it the box's restart_notice from its /wizard/health read (humanitylabs-org/wizard-os#1650).
  return () => {};
}
