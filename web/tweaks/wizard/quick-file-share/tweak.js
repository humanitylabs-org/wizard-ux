export default function setup(api) {
  // The Share button on a chat's file card is shown by tweak.css; core/files.js (canPick) reads this switch for the
  // picker behind Messenger's + menu (humanitylabs-org/wizard-os#1856). Nothing runs here.
  return () => {};
}
