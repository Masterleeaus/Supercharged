#!/usr/bin/env node
/**
 * Strict-mode check for the files listed in tsconfig.strict.json (issues #122, #323).
 *
 * Builds one program from tsconfig.strict.json and reports only diagnostics in the files that config
 * includes. Files pulled in through imports (for example server/storage.ts) are checked by their own
 * area in scripts/typecheck-area.mjs, not here. To move a file into strict mode, add it to the
 * "include" list of tsconfig.strict.json once this script prints 0 errors with it.
 *
 * Exit 0 with no errors, 1 with errors.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configPath = path.join(root, 'tsconfig.strict.json');
const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic: (d) => {
    throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
  },
});
if (!parsed) throw new Error('could not read tsconfig.strict.json');
if (parsed.options.strict !== true) throw new Error('tsconfig.strict.json must set strict: true');

const scope = new Set(parsed.fileNames.map((f) => path.resolve(f)));
const program = ts.createProgram({ rootNames: parsed.fileNames, options: { ...parsed.options, noEmit: true } });
const diagnostics = ts.getPreEmitDiagnostics(program).filter((d) => d.file && scope.has(path.resolve(d.file.fileName)));

for (const d of diagnostics) {
  const { line, character } = d.file.getLineAndCharacterOfPosition(d.start ?? 0);
  console.error(`${path.relative(root, d.file.fileName)}(${line + 1},${character + 1}): TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
}
console.log(`strict scope: ${scope.size} files, ${diagnostics.length} errors`);
process.exit(diagnostics.length === 0 ? 0 : 1);
