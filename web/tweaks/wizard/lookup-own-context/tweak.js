export default function setup(api) {
  // Box-side switch: the Agent Service (wizard-agent-service server/lookup-own-context.mjs, issue 996) reads it;
  // core/lookup-pop.js shows the note or earlier-thread source. Nothing runs here.
  return () => {};
}
