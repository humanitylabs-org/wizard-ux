// A copy of the box's merge for the chat onboarding state, for two-device tests only: wizard-agent-service
// server/ui-preferences.mjs mergeChatOnboarding (with wizard-agent-service#968, 4d3a01e). Every PUT of
// ui-preferences.chatOnboarding goes through it on a real box. Keep it identical to that file.
const ONBOARDING_STEP_IDS = ['importer', 'phone', 'messenger', 'feedback']
const isPlainObject = v => !!v && typeof v === 'object' && !Array.isArray(v)
const LINE_TIME = l => { const m = /:([a-z0-9]+)$/u.exec(l); return m ? parseInt(m[1], 36) : 0 }
export function mergeChatOnboarding(stored, next) {
  if (!isPlainObject(stored) || !isPlainObject(next) || stored.chat !== next.chat) return next
  const out = { ...next }
  const steps = { ...(stored.steps || {}) }
  for (const [k, s] of Object.entries(next.steps || {})) if (steps[k] !== 'done') steps[k] = s
  const lines = [...new Set([...(stored.log || []), ...(next.log || [])])]
  out.log = lines.map((l, i) => [l, i]).sort((a, b) => LINE_TIME(a[0]) - LINE_TIME(b[0]) || a[1] - b[1]).map(([l]) => l).slice(-80)
  const lastAt = (log, start) => Math.max(0, ...(log || []).filter(l => l.startsWith(start)).map(LINE_TIME))
  for (const k of ONBOARDING_STEP_IDS) {
    if (steps[k] === 'skipped' && !next.steps?.[k] && lastAt(next.log, `me:${k}.goto:`) > lastAt(out.log, `me:${k}.skip`)) delete steps[k]
  }
  if (Object.keys(steps).length) out.steps = steps
  if (stored.nudged === true) out.nudged = true
  if (stored.doneAt && !out.doneAt) out.doneAt = stored.doneAt
  if (ONBOARDING_STEP_IDS.includes(out.at) && steps[out.at] && ONBOARDING_STEP_IDS.includes(stored.at) && !steps[stored.at]) out.at = stored.at
  return out
}
