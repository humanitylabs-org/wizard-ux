import test from 'node:test';
import assert from 'node:assert/strict';

test('the Importer is a default pin in the Apps column (it left onboarding), when installed', async () => {
  const parts = await import('../web/layouts/ai-apps/parts.js');
  assert.deepEqual(parts.pinsFrom(null, ['importer', 'wizard-calendar']), ['wizard-calendar', 'importer']);
  assert.deepEqual(parts.pinsFrom(null, ['wizard-calendar']), ['wizard-calendar']);
});
