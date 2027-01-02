/* Separate history (wizard-agent-service#1103). The sheet "Who can read this history" is core (web/core/history-access.js),
 * an agent's settings show the same choice (web/agents/agents.js); the Agent Service (server/history-stores.mjs) reads this
 * switch and keeps the history apart while it is on. */
export default function setup(api) {
  return () => {};
}
