import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('mounted onboarding rechecks both records without discarding the in-progress calendar editor', () => {
  const services = read('client/src/pages/BusinessServicesPage.tsx');
  const calendar = read('client/src/components/business/InitialCalendarSetup.tsx');
  assert.match(services, /const setupVerificationPending=activeServices\.isFetching\|\|calendars\.isFetching/);
  assert.match(services, /step==="calendar"&&!writeBlocked[^\n]+<InitialCalendarSetup[^\n]+verificationPending=\{setupVerificationPending\}/);
  assert.match(services, /step==="ready"&&!writeBlocked&&\(setupVerificationPending\?<p role="status">[^<]+<\/p>:<BusinessSetupReview/);
  assert.match(calendar, /<Button type="submit" disabled=\{busy\|\|verificationPending\|\|!confirmed\}/);
  assert.match(calendar, /function submit\([\s\S]+?if\(sending\.current\|\|verificationPending\|\|!confirmed\|\|scopeLost\)return;[\s\S]+?mutation\.mutate\(/);
  assert.match(calendar, /apiRequest\("POST","\/api\/desk\/business\/onboarding\/calendar",body,\{expectedCompanyId:companyId,expectedActorId\}\)/);
});
