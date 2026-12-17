import test from 'node:test';
import assert from 'node:assert/strict';
import { setupProgress, setupPreferenceKey, setupReviewHidden, saveSetupReviewPreference, showSetupEntry } from '../../client/src/lib/setup-presentation.ts';
const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
};
test('fresh setup starts with services and resumes at the first missing canonical step', () => {
  assert.equal(setupProgress(false, false).step, 'service');
  assert.equal(setupProgress(true, false).step, 'calendar');
  assert.equal(setupProgress(false, true).step, 'service');
  assert.equal(setupProgress(true, true).step, 'review');
});
test('essential progress counts saved records without claiming review or activation', () => {
  for (const service of [false, true]) for (const calendar of [false, true]) {
    const progress = setupProgress(service, calendar);
    assert.equal(progress.saved, Number(service) + Number(calendar));
    assert.deepEqual(progress.steps.map(step => step.done), [service, calendar, false]);
  }
});
test('a saved hide preference never conceals missing essential setup', () => {
  for (const hidden of [false, true]) {
    assert.equal(showSetupEntry(false, false, hidden), true);
    assert.equal(showSetupEntry(true, false, hidden), true);
    assert.equal(showSetupEntry(false, true, hidden), true);
  }
  assert.equal(showSetupEntry(true, true, false), true);
  assert.equal(showSetupEntry(true, true, true), false);
});
test('preference survives reload and stays isolated to company and actor', () => {
  const local = storage();
  const key = setupPreferenceKey('company-a', 'owner-a');
  saveSetupReviewPreference(local, key, true);
  assert.equal(setupReviewHidden(local, setupPreferenceKey('company-a', 'owner-a')), true);
  assert.equal(setupReviewHidden(local, setupPreferenceKey('company-b', 'owner-a')), false);
  assert.equal(setupReviewHidden(local, setupPreferenceKey('company-a', 'owner-b')), false);
  saveSetupReviewPreference(local, key, false);
  assert.equal(setupReviewHidden(local, key), false);
});
test('preference keys reject missing scope and avoid separator collisions', () => {
  assert.throws(() => setupPreferenceKey('', 'owner'));
  assert.throws(() => setupPreferenceKey('company', ''));
  assert.notEqual(setupPreferenceKey('a:b', 'c'), setupPreferenceKey('a', 'b:c'));
});
test('storage failures never interrupt onboarding or falsely hide it', () => {
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };
  const key = setupPreferenceKey('company', 'owner');
  assert.equal(setupReviewHidden(blocked, key), false);
  assert.equal(setupReviewHidden(null, key), false);
  assert.doesNotThrow(() => saveSetupReviewPreference(blocked, key, true));
  assert.doesNotThrow(() => saveSetupReviewPreference(blocked, key, false));
});
test('unknown preference values are not treated as explicit dismissal', () => {
  const local = storage();
  const key = setupPreferenceKey('company', 'owner');
  for (const value of ['true', '0', 'false', 'invalid', '']) {
    local.setItem(key, value);
    assert.equal(setupReviewHidden(local, key), false);
  }
});
