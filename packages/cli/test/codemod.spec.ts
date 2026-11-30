/*
Feature: codemod stage (in-process ESLint fix loop with the migrate rules)
  As a developer running `be upgrade` on an Effect project
  I want the migrate rules applied to every file until nothing changes any more
  So that the rewrite is deterministic, repeatable and never leaves a half-written file

  Background:
    Given a small Effect project in a temp directory (a tsconfig and files under src/)
    And the codemod reads files through ESLint and writes them only through the Fs port

  Scenario: pipe, gen, tryPromise and runPromise reach the expected tree in few passes
    Given a file that uses pipe, Effect.gen, Effect.tryPromise and Effect.runPromise
    When the codemod runs with the real migrate rules
    Then the file holds the better-effect form (airlock, map, op, run with the kind check)
    And the result lists the file as changed
    And at most 4 passes ran and maxPassesReached is false

  Scenario: a second run on the migrated tree changes nothing
    Given the tree produced by the first run
    When the codemod runs again
    Then no file is changed and no file content differs byte for byte

  Scenario: a write failure on the second file leaves the first rewritten and the second untouched
    Given two files that both need rewriting
    And the Fs port fails every write to the second file
    When the codemod runs
    Then the first file is rewritten
    And the second file still has its original text and no temp file is left next to it
    And the result lists an error for the second file

  Scenario: --only limits the files that are rewritten
    Given two files that both need rewriting and an `only` glob that matches the first
    When the codemod runs
    Then only the first file is rewritten

  Scenario: a rule that never settles stops at maxPasses
    Given a plugin whose rule flips a marker in the file on every pass
    When the codemod runs with maxPasses 3
    Then it ran exactly 3 passes and maxPassesReached is true

  Scenario: the default pass limit is 10
    Then DEFAULT_MAX_PASSES is 10

  Scenario: what no rule can fix becomes a site draft
    Given a file that still imports a name with no automatic path
    When the codemod runs
    Then the result holds a draft with the rule, message id, file, line, column and the mapping key of the site
    And the source text is not modified for it

  Scenario: every applied site carries the key of its mapping row (T-1002)
    Given files that use pipe, runPromise, Context.Service with Layer.succeed, and a fake clock
    When the codemod runs with the real migrate rules
    Then every applied draft key is the key of a row of the lint mapping table, never a replacement name such as `run`, `wire` or `#pipe`
    And the draft of an Effect.runPromise call has the key Effect.runPromise

  Scenario: a diagnostic without a mapping row keeps no invented key (T-1002)
    Given a plugin rule that reports a fixable site whose message quotes a name no mapping row has
    When the codemod runs
    Then the applied draft key is not a mapping key and the run does not fail

  Scenario: a malformed diagnostic becomes a draft and never throws (T-1002)
    Given a plugin rule whose message has no back-quoted token, no message id and a position outside the text
    When the codemod runs
    Then the result holds a draft with an undefined key and the other files are still processed

  Scenario: a file that does not exist is reported, the others are still processed
    Given a file list with one missing path and one file that needs rewriting
    When the codemod runs
    Then the result lists an error for the missing path
    And the other file is rewritten

  Scenario: no TODO comment is ever written
    When the codemod has run on a fixable file and on a file with residual diagnostics
    Then no file of the after-trees contains a TODO comment

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import type { ESLint, Rule } from 'eslint';
import { MAPPING } from '@better-effect/lint';
import { DEFAULT_MAX_PASSES, runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  failingWritePorts,
  listDir,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

const EFFECT_A = [
  "import { Effect, pipe } from 'effect';",
  'export const load = (id: string) =>',
  '  pipe(',
  '    Effect.tryPromise({ try: () => fetch(id), catch: (e) => new Error(String(e)) }),',
  '    Effect.map((r) => r.status),',
  '  );',
  'export const main = Effect.gen(function* () {',
  "  const s = yield* load('x');",
  '  return s + 1;',
  '});',
  'export const go = () => Effect.runPromise(main);',
  '',
].join('\n');

const AFTER_A = [
  "import { pipe } from 'effect';",
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import { airlock, map, op, run } from '@better-effect/core';",
  'export const load = (id: string) =>',
  '  map(airlock({ classify: (e) => new Error(String(e)) })(() => fetch(id)), (r) => r.status);',
  'export const main = op<{ errors: ErrorOf<ReturnType<typeof load>>; deps: Deps<ReturnType<typeof load>> }>()(async function main({ use }) {',
  "  const s = await use(load('x'));",
  '  return s + 1;',
  '});',
  "export const go = () => run(main, {}).then((r) => { if (r.kind !== 'ok') throw r.kind === 'aborted' ? r.reason : r.error; return r.value; });",
  '',
].join('\n');

const EFFECT_B = [
  "import { Effect } from 'effect';",
  'export const plain = () => Effect.runPromise(Effect.succeed(1));',
  '',
].join('\n');

const AFTER_B = [
  "import { op, run } from '@better-effect/core';",
  "export const plain = () => run(op()(async function b_L2() { return 1; }), {}).then((r) => { if (r.kind !== 'ok') throw r.kind === 'aborted' ? r.reason : r.error; return r.value; });",
  '',
].join('\n');

/** A rule that rewrites its own output forever: the marker alternates between `a` and `b`. */
const flipRule: Rule.RuleModule = {
  meta: { type: 'problem', fixable: 'code', schema: [], messages: { flip: 'marker flips' } },
  create(context) {
    return {
      Program(node) {
        const text = context.sourceCode.text;
        const at = text.indexOf('flip-') + 'flip-'.length;
        context.report({
          node,
          messageId: 'flip',
          fix: (fixer) => fixer.replaceTextRange([at, at + 1], text[at] === 'a' ? 'b' : 'a'),
        });
      },
    };
  },
};
const FLIP_PLUGIN: ESLint.Plugin = { rules: { 'migrate-flip': flipRule } };

const SERVICES = [
  "import { Context, Effect, Layer } from 'effect';",
  "export class Store extends Context.Service<Store, { readonly load: (id: string) => Effect.Effect<string> }>()('sample/Store') {}",
  'export const storeLayer: Layer.Layer<Store> = Layer.succeed(Store)({ load: (id) => Effect.succeed(id) });',
  '',
].join('\n');

const FAKE_CLOCK = [
  "import { Effect } from 'effect';",
  "import { TestClock } from 'effect/testing';",
  'export const clock = TestClock.layer();',
  'export const go = () => Effect.runPromise(Effect.succeed(1));',
  '',
].join('\n');

/** A fixable rule that quotes `made-up` in its message, which no mapping row has. */
const quotingRule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    messages: { quoted: 'replace with `made-up`' },
  },
  create(context) {
    return {
      Program(node) {
        const text = context.sourceCode.text;
        const at = text.indexOf('todo-rewrite');
        if (at < 0) return;
        context.report({
          node,
          messageId: 'quoted',
          fix: (fixer) => fixer.replaceTextRange([at, at + 'todo-rewrite'.length], 'rewritten'),
        });
      },
    };
  },
};
const QUOTING_PLUGIN: ESLint.Plugin = { rules: { 'migrate-quote': quotingRule } };

/** A rule whose message has no back-quoted token and which reports at a location outside the text. */
const malformedRule: Rule.RuleModule = {
  meta: { type: 'problem', schema: [], messages: {} },
  create(context) {
    return {
      Program() {
        context.report({
          loc: { line: 999, column: 999 },
          message: 'plain words only',
        });
      },
    };
  },
};
const MALFORMED_PLUGIN: ESLint.Plugin = { rules: { 'migrate-malformed': malformedRule } };

afterAll(cleanupProjects);

describe('codemod', () => {
  it('[codemod] pipe, gen, tryPromise and runPromise reach the expected tree in at most 4 passes', async () => {
    const dir = await makeProject({ 'src/a.ts': EFFECT_A });
    const plugin = await loadRealPlugin();
    const result = await runCodemod({ cwd: dir, files: ['src/a.ts'], plugin }, realPorts);
    expect(await readFileText(dir, 'src/a.ts')).toBe(AFTER_A);
    expect(result.changedFiles).toEqual(['src/a.ts']);
    expect(result.passes).toBeLessThanOrEqual(4);
    expect(result.maxPassesReached).toBe(false);
    expect(result.errors).toEqual([]);
  });

  it('[codemod] a second run on the migrated tree changes nothing (idempotent)', async () => {
    const dir = await makeProject({ 'src/a.ts': AFTER_A, 'src/b.ts': AFTER_B });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/a.ts', 'src/b.ts'], plugin },
      realPorts,
    );
    expect(result.changedFiles).toEqual([]);
    expect(await readFileText(dir, 'src/a.ts')).toBe(AFTER_A);
    expect(await readFileText(dir, 'src/b.ts')).toBe(AFTER_B);
  });

  it('[codemod] a write failure on the second file keeps the first rewritten and the second untouched', async () => {
    const dir = await makeProject({ 'src/a.ts': EFFECT_A, 'src/b.ts': EFFECT_B });
    const plugin = await loadRealPlugin();
    const ports = failingWritePorts((path) => path.includes('src/b.ts'));
    const result = await runCodemod({ cwd: dir, files: ['src/a.ts', 'src/b.ts'], plugin }, ports);
    expect(await readFileText(dir, 'src/a.ts')).toBe(AFTER_A);
    expect(await readFileText(dir, 'src/b.ts')).toBe(EFFECT_B);
    expect(await listDir(dir, 'src')).toEqual(['a.ts', 'b.ts']);
    expect(result.changedFiles).toEqual(['src/a.ts']);
    expect(result.errors.map((e) => e.file)).toEqual(['src/b.ts']);
    expect(result.errors[0]?.message).toContain('disk full');
  });

  it('[codemod] --only limits rewriting to the files that match the glob', async () => {
    const dir = await makeProject({ 'src/a.ts': EFFECT_A, 'src/b.ts': EFFECT_B });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/a.ts', 'src/b.ts'], only: 'src/a*.ts', plugin },
      realPorts,
    );
    expect(result.changedFiles).toEqual(['src/a.ts']);
    expect(await readFileText(dir, 'src/a.ts')).toBe(AFTER_A);
    expect(await readFileText(dir, 'src/b.ts')).toBe(EFFECT_B);
  });

  it('[codemod] a rule that never settles stops at maxPasses and says so', async () => {
    const dir = await makeProject({ 'src/m.ts': "export const mark = 'flip-a';\n" });
    const result = await runCodemod(
      { cwd: dir, files: ['src/m.ts'], maxPasses: 3, plugin: FLIP_PLUGIN },
      realPorts,
    );
    expect(result.maxPassesReached).toBe(true);
    expect(result.passes).toBe(3);
  });

  it('[codemod] the default pass limit is 10', () => {
    expect(DEFAULT_MAX_PASSES).toBe(10);
  });

  it('[codemod] residual diagnostics become site drafts with mapping key and message id', async () => {
    const dir = await makeProject({ 'src/a.ts': AFTER_A });
    const plugin = await loadRealPlugin();
    const result = await runCodemod({ cwd: dir, files: ['src/a.ts'], plugin }, realPorts);
    expect(result.residual).toEqual([
      expect.objectContaining({
        rule: 'migrate-imports',
        messageId: 'fallbackModule',
        file: 'src/a.ts',
        line: 1,
        column: 10,
        key: 'pipe',
      }),
    ]);
    expect(await readFileText(dir, 'src/a.ts')).toBe(AFTER_A);
  });

  it('[codemod] every applied draft key is the key of a mapping row (T-1002)', async () => {
    const dir = await makeProject({
      'src/a.ts': EFFECT_A,
      'src/s.ts': SERVICES,
      'src/c.ts': FAKE_CLOCK,
    });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/a.ts', 'src/s.ts', 'src/c.ts'], plugin },
      realPorts,
    );
    const known = new Set(MAPPING.map((entry) => entry.key));
    const applied = result.applied ?? [];
    expect(applied.length).toBeGreaterThan(0);
    expect(applied.filter((draft) => draft.key === undefined || !known.has(draft.key))).toEqual([]);
    expect(applied.map((draft) => draft.rule)).toEqual(
      expect.arrayContaining(['migrate-pipe', 'migrate-run', 'migrate-services']),
    );
    const run = applied.find((draft) => draft.rule === 'migrate-run');
    expect(run?.key).toBe('Effect.runPromise');
  });

  it('[codemod] a diagnostic that names no mapping row keeps no invented mapping key (T-1002)', async () => {
    const dir = await makeProject({ 'src/q.ts': "export const x = 'todo-rewrite';\n" });
    const result = await runCodemod(
      { cwd: dir, files: ['src/q.ts'], plugin: QUOTING_PLUGIN },
      realPorts,
    );
    const known = new Set(MAPPING.map((entry) => entry.key));
    expect(result.errors).toEqual([]);
    expect(result.applied).toHaveLength(1);
    const key = result.applied?.[0]?.key;
    expect(key === undefined || !known.has(key)).toBe(true);
    expect(key).toBeUndefined();
  });

  it('[codemod] a malformed diagnostic becomes a draft with no key and never throws (T-1002)', async () => {
    const dir = await makeProject({ 'src/m.ts': 'export const m = 1;\n' });
    const result = await runCodemod(
      { cwd: dir, files: ['src/m.ts'], plugin: MALFORMED_PLUGIN },
      realPorts,
    );
    expect(result.errors).toEqual([]);
    expect(result.residual).toEqual([
      expect.objectContaining({ rule: 'migrate-malformed', messageId: '', key: undefined }),
    ]);
  });

  it('[codemod] a missing file is reported and the other files are still processed', async () => {
    const dir = await makeProject({ 'src/b.ts': EFFECT_B });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/gone.ts', 'src/b.ts'], plugin },
      realPorts,
    );
    expect(result.errors.map((e) => e.file)).toEqual(['src/gone.ts']);
    expect(result.changedFiles).toEqual(['src/b.ts']);
    expect(await readFileText(dir, 'src/b.ts')).toBe(AFTER_B);
  });

  it('[codemod] no TODO comment is ever written to a rewritten tree', async () => {
    const dir = await makeProject({ 'src/a.ts': EFFECT_A, 'src/b.ts': EFFECT_B });
    const plugin = await loadRealPlugin();
    await runCodemod({ cwd: dir, files: ['src/a.ts', 'src/b.ts'], plugin }, realPorts);
    for (const file of ['src/a.ts', 'src/b.ts']) {
      expect(await readFileText(dir, file)).not.toMatch(/todo/i);
    }
  });
});
