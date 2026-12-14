// Regression guard for issue #630: appointment writes must repeat the verified tenant scope.
// A preceding company-scoped SELECT is not sufficient protection for UPDATE or DELETE.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../../server/routes/flow-automation/appointments.ts', import.meta.url), 'utf8');

function assertCompanyScopedWrites(kind, expectedCount) {
  const re = new RegExp('\\\\.' + kind + '\\\\(appointments\\\\)', 'g');
  const sites = [...source.matchAll(re)];
  assert.equal(sites.length, expectedCount, `expected ${expectedCount} appointment ${kind} sites; found ${sites.length}`);

  for (const site of sites) {
    const whereAt = source.indexOf('.where(', site.index);
    assert.notEqual(whereAt, -1, `appointment ${kind} at offset ${site.index} has no WHERE clause`);
    const endToken = kind === 'update' ? '.returning()' : ';';
    const endAt = source.indexOf(endToken, whereAt);
    assert.notEqual(endAt, -1, `appointment ${kind} at offset ${site.index} has no bounded query end`);
    const predicate = source.slice(whereAt, endAt);
    assert.match(predicate, /eq\\(appointments\\.companyId,\\s*companyId\\)/,
      `appointment ${kind} at offset ${site.index} does not constrain company_id`);
    assert.match(predicate, /eq\\(appointments\\.id,\\s*id\\)/,
      `appointment ${kind} at offset ${site.index} does not constrain the appointment id`);
  }
}

test('every appointment UPDATE includes id and verified company scope', () => {
  assertCompanyScopedWrites('update', 3);
});

test('every appointment DELETE includes id and verified company scope', () => {
  assertCompanyScopedWrites('delete', 1);
});
