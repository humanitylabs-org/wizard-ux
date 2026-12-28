/* Keep the disk from filling up (wizard-app-manager#1887): a box-side switch read by the App Manager
 * (wam/disk_space.py). The shell changes nothing while it is on. */
export default function setup(api) {
  // Box-side switch: the App Manager (wam/disk_space.py) reads it; nothing runs here.
  return () => {};
}
