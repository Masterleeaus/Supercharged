import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

// Run the actual page handlers using synthetic visits and an in-memory queue boundary.
const source = readFileSync(new URL('../../client/src/pages/BusinessOfflineVisitsPage.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX},
}).outputText;

test('offline evidence stays with its visit when switching away and back', async () => {
  let index = 0;
  const hooks = [], submitted = [];
  const exports = {};
  const visits = ['visit-a', 'visit-b'].map(id => ({id, title: id, status: 'in_progress', jobStatus: 'in_progress'}));
  const jsx = (type, props) => ({type, ...props});
  const modules = {
    react: {
      useState(initial) {
        const i = index++;
        if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial;
        return [hooks[i], value => { hooks[i] = typeof value === 'function' ? value(hooks[i]) : value; }];
      },
      useRef(initial) { return hooks[index++] ?? (hooks[index - 1] = {current: initial}); },
      useEffect() {},
    },
    'react/jsx-runtime': {jsx, jsxs: jsx, Fragment: 'fragment'},
    '@/lib/auth-storage': {
      AuthStorage: {getAuthHeader: () => 'Bearer x.' + btoa(JSON.stringify({companyId: 'company'})) + '.x', isSessionTimedOut: () => false},
    },
    '@/lib/workspace-company-request': {checkedWorkspaceAuthorization() {}, workspaceActorId: () => 'worker'},
    '@/lib/queryClient': {apiRequest: async () => ({json: async () => ({data: visits})})},
    '@/lib/offline-visit-queue': {
      checkedVisit: value => value, offlineVisitPath: '/offline',
      openOfflineVisitQueue: async () => ({close() {}, queue: {
        items: async () => [],
        enqueue: async (row, note) => { submitted.push([row.id, note]); },
      }}),
    },
  };
  runInNewContext(code, {exports, atob, require(name) {
    if (name.startsWith('@/components/ui/')) {
      const nameByFile = {button: 'Button', card: 'Card', input: 'Input', textarea: 'Textarea'};
      const type = nameByFile[name.split('/').at(-1)];
      return {[type]: type};
    }
    assert.ok(modules[name], name);
    return modules[name];
  }});
  function walk(node) {
    return Array.isArray(node) ? node.flatMap(walk) : node && typeof node === 'object' ? [node, ...walk(node.children)] : [];
  }
  function find(label) {
    index = 0;
    const result = walk(exports.default()).find(n => n['aria-label'] === label || n.children === label);
    assert.ok(result, label);
    return result;
  }
  const change = (label, value) => find(label).onChange({target: {value}});
  change('Device recovery key', 'local test key');
  find('Unlock').onClick();
  await setImmediate();
  change('In-progress visit', 'visit-a');
  change('Completion evidence', 'note for A');
  change('In-progress visit', 'visit-b');
  assert.equal(find('Completion evidence').value, '');
  assert.equal(find('Save encrypted completion').disabled, true);
  assert.deepEqual(submitted, []);
  change('Completion evidence', 'note for B');
  change('In-progress visit', 'visit-a');
  assert.equal(find('Completion evidence').value, 'note for A');
  find('Save encrypted completion').onClick();
  await setImmediate();
  assert.deepEqual(submitted, [['visit-a', 'note for A']]);
  change('In-progress visit', 'visit-b');
  assert.equal(find('Completion evidence').value, 'note for B');
  find('Lock device vault').onClick();
  change('Device recovery key', 'local test key');
  find('Unlock').onClick();
  await setImmediate();
  change('In-progress visit', 'visit-b');
  assert.equal(find('Completion evidence').value, '');
});
