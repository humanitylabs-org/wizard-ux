// Model guidance feed (wizard-os#1629, switch wizard/model-guidance): GET /wizard-os-home/store-data/wizard/v1/model-guidance.
//
// The model menus' "Best for ..." lines come from ONE list, web/core/model-guidance.json. This read-only route serves that
// file as it stands on wizard-ux main on GitHub, so an edit merged there reaches every box within the hour with no
// release (the shell's CSP keeps connect-src 'self', so the browser can't read GitHub itself). It sends nothing about the
// box or its owner: one fixed public URL, no query, no headers beyond Accept. Any failure is a 502 and the shell uses the
// copy it shipped with. The shell checks every field again before showing it (as text only).
import { readCapped } from './store-index-views.mjs';

export const MODEL_GUIDANCE_URL = 'https://raw.githubusercontent.com/humanitylabs-org/wizard-ux/main/web/core/model-guidance.json';
const LIMIT = 64 * 1024;
const TTL_MS = 60 * 60e3; // an hour: edits show up the same day; GitHub is asked at most once an hour per box
const RETRY_MS = 5 * 60e3; // after a failed read

export function createModelGuidanceFeed({ url = MODEL_GUIDANCE_URL, fetchImpl = fetch, now = Date.now, timeoutMs = 8000 } = {}) {
  let good = null, failedAt = 0;
  return async function feed() {
    if (good && now() - good.at < TTL_MS) return { status: 200, body: good.body };
    if (failedAt && now() - failedAt < RETRY_MS) return good ? { status: 200, body: good.body, stale: true } : { status: 502, body: { error: 'guidance_unavailable' } };
    try {
      const r = await fetchImpl(url, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error('status');
      const body = JSON.parse((await readCapped(r, LIMIT)).toString('utf8'));
      if (body?.schema !== 'wizard.model-guidance/1' || !Array.isArray(body.models)) throw new Error('schema');
      good = { at: now(), body: { schema: body.schema, updated: typeof body.updated === 'string' ? body.updated.slice(0, 32) : '', models: body.models.slice(0, 100) } };
      failedAt = 0;
      return { status: 200, body: good.body };
    } catch {
      failedAt = now();
      return good ? { status: 200, body: good.body, stale: true } : { status: 502, body: { error: 'guidance_unavailable' } };
    }
  };
}
