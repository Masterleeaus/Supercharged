import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const panel=read('client/src/components/business/JobCompletionReviewPanel.tsx');
const page=read('client/src/pages/BusinessJobsPage.tsx');

test('job and visit mutations refresh the actual company and actor scoped review query on both success and uncertain failure',()=>{
  assert.match(page,/client\.invalidateQueries\(\{queryKey:\["business-job-completion-review",companyId,actorId\]\}\)/);
  assert.match(page,/onSuccess:async\(\)=>\{await refresh\(\);\},onError:async\(_error,op\)=>\{[^}]*await refresh\(\);\}/);
  assert.match(panel,/queryKey:\["business-job-completion-review",companyId,actorId,jobId\]/);
});
test('review changes invalidate the shared manual-task settings and other job previews',()=>{
  assert.match(panel,/onSettled:async\(\)=>\{\s*await Promise\.all/);
  assert.match(panel,/invalidateQueries\(\{queryKey:\["job-completion-settings",companyId,actorId\]\}\)/);
  assert.match(panel,/invalidateQueries\(\{queryKey:\["business-job-completion-review",companyId,actorId\]\}\)/);
  assert.match(panel,/confirmation\.revision!==data\.revision\|\|confirmation\.planKey!==data\.planKey\)\)setConfirmation\(null\)/);
});
test('review requests and responses check current session; stale scope cannot render cached data',()=>{
  assert.match(panel,/function verify\(\)\{checkedWorkspaceAuthorization\(AuthStorage\.getAuthHeader\(\),companyId,actorId\);\}/);
  assert.match(panel,/function checked\(raw:unknown\):Review\{\s*verify\(\)/);
  assert.match(panel,/queryFn:async\(\)=>\{verify\(\);return checked/);
  assert.match(panel,/confirmed:true\}\)=>\{verify\(\);return checked/);
  assert.match(panel,/const data=!lost&&query\.isSuccess&&query\.isFetchedAfterMount/);
  assert.match(panel,/window\.addEventListener\("storage",check\)/);
});


test('completion review renders recorded checklist counts without a new writer or completion authority',()=>{
  assert.match(panel,/checklist:z\.object/);
  assert.match(panel,/data\.checklist\.completed/);
  assert.match(panel,/data\.checklist\.outstanding/);
  assert.match(panel,/No checklist items recorded/);
  assert.match(panel,/completion still uses the existing job rules/);
});
