import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
test('registration sends an explicitly provided company name to native first-company provisioning',()=>{
 const login=read('client/src/pages/LoginPage.tsx'),route=read('server/routes/auth-routes.ts');
 assert.match(login,/registerForm.register\("companyName"\)/);
 assert.match(login,/companyName: registerData.companyName.trim\(\)/);
 assert.match(login,/companyName: z.string\(\).trim\(\).max\(120/);
 assert.match(route,/ensureFirstCompany\(db, user.id, req, companyName\)/);
 assert.match(login,/pendingInviteRedirect\(\) \?\? roleRedirect/);
});
test('dashboard mounts native setup without provider or communications dependency',()=>{
 const page=read('client/src/pages/Dashboard.tsx'),entry=read('client/src/components/business/BusinessSetupEntry.tsx');
 assert.match(page,/<BusinessSetupEntry \/>/);
 assert.match(entry,/canRemoveCustomer\(active.role\)/);
 assert.match(entry,/expectedCompanyId:companyId,expectedActorId:actorId/);
 assert.match(entry,/apiRequest\("GET",servicesPath\+"\?includeInactive=false",undefined,scope\)/);
 assert.match(entry,/apiRequest\("GET",bookingBase\+"\/calendars",undefined,scope\)/);
 assert.match(entry,/if\(!showSetupEntry\(serviceReady,calendarReady,reviewHidden\)\)return null/);
 assert.match(entry,/const essentialSaved=serviceReady&&calendarReady/);
 assert.match(entry,/essentialSaved\?<><Button asChild><Link href=\{setupBookingsPath\}>Open bookings/);
 assert.match(entry,/onClick=\{hideReview\}>Hide setup reminder/);
 assert.match(entry,/saveSetupReviewPreference\(window.localStorage,preferenceKey,true\)/);
 assert.match(entry,/BusinessSetupProgress serviceReady=\{serviceReady\} calendarReady=\{calendarReady\}/);
 assert.match(entry,/!query.isFetchedAfterMount/);
 assert.match(entry,/href="\/app\/services"/);
 assert.doesNotMatch(entry,/apiRequest\("(POST|PUT|PATCH|DELETE)"/);
});
