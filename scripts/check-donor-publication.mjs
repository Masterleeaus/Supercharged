import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// #891: detect new private source locators without printing their values.
const patterns = [
  ['library-file-id', /\bfile_[0-9a-f]{20,}\b/i],
  ['external-account-locator', /\bexternal-(?:gdrive|dropbox|box|sharepoint|onedrive):/i],
  ['private-folder-path', /\/(?:Google Drive|MASTER Software)\/|(?:^|[\s"'(])Google Drive\/100GB Storage\b/i],
  ['drive-file-reference', /\bDrive (?:file|ID)\s+[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/i],
  ['private-resource-url', /https?:\/\/(?:drive\.google\.com\/(?:file\/d\/|drive\/(?:u\/\d+\/)?folders\/|open\?id=)|docs\.google\.com\/(?:document|spreadsheets|presentation)\/d\/|chatgpt\.com\/library\/d\/)/i],
];

export function scanAddedLines(diff) {
  const counts = new Map();
  let oldLeft = 0;
  let newLeft = 0;
  for (const line of diff.split('\n')) {
    if (oldLeft === 0 && newLeft === 0) {
      const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      if (hunk) {
        oldLeft = Number(hunk[1] ?? 1);
        newLeft = Number(hunk[2] ?? 1);
      }
      continue;
    }
    if (line.startsWith('\\')) continue;
    if (line.startsWith('-')) {
      oldLeft--;
    } else if (line.startsWith('+')) {
      newLeft--;
      for (const [kind, pattern] of patterns) {
        if (pattern.test(line.slice(1))) counts.set(kind, (counts.get(kind) ?? 0) + 1);
      }
    } else if (line.startsWith(' ')) {
      oldLeft--;
      newLeft--;
    } else {
      throw Error('Malformed diff');
    }
    if (oldLeft < 0 || newLeft < 0) throw Error('Malformed diff');
  }
  if (oldLeft !== 0 || newLeft !== 0) throw Error('Incomplete diff');
  return Object.fromEntries(counts);
}

// PR comparison must use the actual event head, not the synthetic merge checkout.
// Push comparison retains exact before/after semantics.
export function publicationDiffArgs(base, head, mode) {
  const sha = /^[0-9a-f]{40}$/i;
  if (typeof base !== 'string' || !sha.test(base) || typeof head !== 'string' ||
      (!sha.test(head) && !(head === 'HEAD' && mode === 'push')) ||
      !['pr', 'push'].includes(mode)) throw Error('Invalid comparison range');
  const range = mode === 'pr' ? [base + '...' + head] : [base, head];
  return ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--text', '--unified=0', ...range, '--', 'docs/'];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = publicationDiffArgs(process.argv[2], process.argv[3] ?? 'HEAD', process.argv[4] ?? 'push');
    const diff = execFileSync('git', args, {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const counts = scanAddedLines(diff);
    if (Object.keys(counts).length) {
      console.error('Donor publication preflight failed (redacted categories and line counts):', JSON.stringify(counts));
      process.exitCode = 1;
    } else {
      console.log('Donor publication preflight: no known private locator patterns in added docs lines.');
    }
  } catch {
    // Never emit git output or offending text to a public workflow log.
    console.error('Donor publication preflight could not complete; check base SHA and diff bounds.');
    process.exitCode = 1;
  }
}
