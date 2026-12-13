#!/usr/bin/env node
// Ratchet for explicit `any` (issue #15).
// Fails when lines ADDED in this change (vs a base ref) use `any` in server/, shared/ or client/src/.
// Existing `any` is not checked here: it is counted and reported only.
// Usage: node scripts/check-any-ratchet.mjs [baseRef=origin/main] [--count [--ceiling file.json]]
// With --ceiling, the count fails when it is above the recorded ceiling, so the total can never
// rise between releases. Lower the ceiling in the same change that removes `any`.
// Escape hatch for a justified line: add the comment `ratchet-allow-any` on the same line.
// Moved code is not new: an added line whose trimmed text matches a line removed in the same
// change (one for one) does not count, so splitting a file does not trip the ratchet.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const countOnly = args.includes("--count");
const ceilingIndex = args.indexOf("--ceiling");
const ceilingFile = ceilingIndex >= 0 ? args[ceilingIndex + 1] : null;
const base = args.find((a, i) => !a.startsWith("--") && (ceilingIndex < 0 || i !== ceilingIndex + 1)) ?? "origin/main";
const SCOPE = ["server", "shared", "client/src"];
const EXT = /\.(ts|tsx|mts|cts)$/;
const ANY = /(:\s*any\b(?!\s*=>)|\bas\s+any\b|<any>|\bany\[\])/;

const git = (argv) => execFileSync("git", argv, { encoding: "utf8", maxBuffer: 1 << 26 });

if (countOnly) {
  const out = git(["grep", "-c", "-E", ":\\s*any\\b|\\bas\\s+any\\b", "--", ...SCOPE]);
  const total = out.split("\n").filter(Boolean).reduce((n, l) => n + Number(l.split(":").pop()), 0);
  if (!ceilingFile) {
    console.log(`explicit any occurrences (baseline count, not a failure): ${total}`);
    process.exit(0);
  }
  const ceiling = Number(JSON.parse(readFileSync(ceilingFile, "utf8")).ceiling);
  if (!Number.isInteger(ceiling) || ceiling < 0) {
    console.error(`any-ceiling: ${ceilingFile} has no whole-number "ceiling".`);
    process.exit(1);
  }
  if (total > ceiling) {
    console.error(`any-ceiling: ${total} lines with explicit any, above the ceiling of ${ceiling} in ${ceilingFile}.`);
    process.exit(1);
  }
  console.log(`explicit any: ${total} lines, ceiling ${ceiling}.${total < ceiling ? ` Lower the ceiling to ${total} in ${ceilingFile}.` : ""}`);
  process.exit(0);
}

const diff = git(["diff", "-U0", "--no-color", `${base}...HEAD`, "--", ...SCOPE]);
const removed = new Map();
for (const raw of diff.split("\n")) {
  if (!raw.startsWith("-") || raw.startsWith("---")) continue;
  const key = raw.slice(1).trim();
  if (ANY.test(key)) removed.set(key, (removed.get(key) ?? 0) + 1);
}
const failures = [];
let file = null;
let lineNo = 0;
for (const raw of diff.split("\n")) {
  if (raw.startsWith("+++ ")) {
    file = raw.slice(4).replace(/^b\//, "");
    continue;
  }
  const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
  if (hunk) {
    lineNo = Number(hunk[1]);
    continue;
  }
  if (!raw.startsWith("+") || raw.startsWith("+++")) continue;
  const text = raw.slice(1);
  if (file && EXT.test(file) && ANY.test(text) && !text.includes("ratchet-allow-any")) {
    const key = text.trim();
    const moved = removed.get(key) ?? 0;
    if (moved > 0) removed.set(key, moved - 1);
    else failures.push(`${file}:${lineNo}: ${key}`);
  }
  lineNo += 1;
}

if (failures.length) {
  console.error(`any-ratchet: ${failures.length} new explicit any in changed lines (base ${base}):`);
  for (const f of failures) console.error("  " + f);
  console.error("Use a precise type, unknown with narrowing, or add `ratchet-allow-any` with a reason.");
  process.exit(1);
}
console.log(`any-ratchet: no new explicit any in changed lines (base ${base}).`);
