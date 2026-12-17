export default function setup(api) {
  // Box-side switch: the Agent Service (wizard-agent-service server/lookup-research.mjs, issue 988) reads it; core/lookup-pop.js
  // shows the answer's source link. Nothing runs here.
  return () => {};
}
