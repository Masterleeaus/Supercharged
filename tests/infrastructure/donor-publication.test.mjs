import test from 'node:test';
import assert from 'node:assert/strict';
import { scanAddedLines } from '../../scripts/check-donor-publication.mjs';

const added = (...lines) => '@@ -0,0 +1,' + lines.length + ' @@\n' + lines.map(l => '+' + l).join('\n');
const synthetic = 'file_' + 'a'.repeat(32);
test('detect known locator categories without returning values', () => {
  const findings = scanAddedLines(added(synthetic, 'external-gdrive:example', '/MASTER Software/example', 'Drive file ' + 'X'.repeat(25), 'https://drive.google.com/file/d/synthetic'));
  assert.deepEqual(findings, {'library-file-id':1,'external-account-locator':1,'private-folder-path':1,'drive-file-reference':1,'private-resource-url':1});
  assert.ok(!JSON.stringify(findings).includes(synthetic));
});
test('ordinary donor names, content hashes and removed private locators are permitted', () => {
  assert.deepEqual(scanAddedLines('@@ -1 +1 @@\n-' + synthetic + '\n+Titan donor.zip SHA256 ' + 'b'.repeat(64)), {});
});
test('an added line that looks like a file header is still checked', () => {
  assert.deepEqual(scanAddedLines(added('++ ' + synthetic)), {'library-file-id':1});
});
test('multiple hunks, file headers and no-newline markers', () => {
  assert.deepEqual(scanAddedLines('+++ b/docs/donor.md\n@@ -1 +1 @@\n-old\n+' + synthetic + '\n\\ No newline at end of file\n@@ -4,0 +5 @@\n+' + synthetic), {'library-file-id':2});
});
test('incomplete or inconsistent hunks fail closed', () => {
  assert.throws(() => scanAddedLines('@@ -0,0 +1,2 @@\n+one'), /Incomplete/);
  assert.throws(() => scanAddedLines('@@ -1 +1 @@\n-old\nunexpected'), /Malformed/);
});
