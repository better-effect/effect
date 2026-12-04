/*
Feature: codemod stage (in-process ESLint fix loop with the migrate rules)
  As a developer running `better-effect upgrade` on an Effect project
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

  Scenario: a memo read site carries the Cache.makeWith key (T-1272)
    Given a file with `const makeItemCache = Cache.makeWith(...)` and `const cache = yield* makeItemCache` in a generator
    When the codemod runs with the real migrate rules
    Then the migrate-cache autoMemo draft of the read line has the key Cache.makeWith
    And every applied draft key is the key of a row of the lint mapping table (no unmapped report site)

  Scenario: a failure's tag read becomes `name` and its site keeps the Data.TaggedError key (T-1172)
    Given a file with a `Data.TaggedError` class and a function that compares `e._tag` on a parameter typed with it
    When the codemod runs with the real migrate rules
    Then the comparison reads `e.name === 'NotFound'` and the class extends `NamedError('NotFound')`
    And the migrate-tagged-error autoErrorTagRead draft of the comparison line has the key Data.TaggedError
    And a read of `_tag` on a value that is not provably a failure is left as written

  Scenario: a retry over a deadline gets the idempotent mark (T-1177, SP-17)
    Given a file with `Effect.retry(Effect.timeout(fetchRow, '1 second'), { times: 2 })`, one with the same pipeline written with `pipe`, and one retry over a plain op
    When the codemod runs with the real migrate rules
    Then the deadline retries read `retry(idempotent(timeout(fetchRow, ...)), ...)` and import `idempotent` from the core package
    And the plain retry is not marked
    And every applied draft key is the key of a row of the lint mapping table
    And a second run changes nothing

  Scenario: a cache built in a generator is created once outside the op it becomes (T-1317)
    Given a file with `const cache = yield* Cache.makeWith(...)` in an `Effect.gen` whose lookup reads only module names
    When the codemod runs with the real migrate rules
    Then the output has `const cache = memo(` before the op and no `use(memo(` anywhere
    And the op reads the cache as `await use(cache('a'))`
    And the migrate-cache draft of the construction line (taken from the first probe of the original text) has the key Cache.makeWith
    And every applied draft key is the key of a row of the lint mapping table

  Scenario: a test fixture clock layer derived from the real clock becomes a fake clock (T-1315)
    Given a helper `(nowMs) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ ... })))` that pins the wall time and delegates sleep and monotonic time to `real`
    When the codemod runs with the real migrate rules
    Then the helper is `(nowMs) => fakeClock({ now: nowMs, sleep: 'real' })` and no `Clock.Clock` or `Layer.effect` is left
    And the migrate-time autoFakeClock draft has the key of a row of the lint mapping table
    And a second run changes nothing and leaves no residual site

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

  Scenario: duplicate imports are merged and the formatter runs over the changed files (T-1004)
    Given a file whose rewrite adds an import from a module it already imports
    When the codemod runs
    Then the module is imported once per kind and every import statement has its own line
    And the result names the formatter used, `none` when the project has none
    And an oxfmt in node_modules/.bin runs on the changed files only and wins over prettier
    And prettier runs only when the project has a prettier config
    And a formatter that fails leaves the merged text, adds no error and reports formatError
    And a second run changes nothing and does not run the formatter

Unit tests are generated from this BDD description.
*/
import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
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
  writeTree,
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
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import { airlock, map, op, run, unwrap } from '@better-effect/core';",
  'export const load = (id: string) =>',
  '  map(airlock({ classify: (e) => new Error(String(e)), retryOnError: false })(() => fetch(id)), (r) => r.status);',
  "export const main = op<{ errors: ErrorOf<ReturnType<typeof load>>; deps: Deps<ReturnType<typeof load>> }>('main')(async ({ use }) => {",
  "  const s = await use(load('x'));",
  '  return s + 1;',
  '});',
  'export const go = () => run(main, {}).then(unwrap);',
  '',
].join('\n');

/** The migrated tree of EFFECT_A that still imports a module with no automatic path (T-1399). */
const LEFTOVER_A = `import { Stream } from 'effect';\n${AFTER_A}`;

const EFFECT_B = [
  "import { Effect } from 'effect';",
  'export const plain = () => Effect.runPromise(Effect.succeed(1));',
  '',
].join('\n');

const AFTER_B = [
  "import { op, run, unwrap } from '@better-effect/core';",
  "export const plain = () => run(op('b_L2')(async () => 1), {}).then(unwrap);",
  '',
].join('\n');

/** A rule that rewrites its own output forever: the marker alternates between `a` and `b`. */
const flipRule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    messages: { flip: 'marker flips' },
  },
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

const CLOCK_FIXTURE = [
  "import { Clock, Effect, Layer } from 'effect';",
  'export const fixedClock = (nowMs: number) =>',
  '  Layer.effect(',
  '    Clock.Clock,',
  '    Effect.map(Clock.Clock, (real) => ({',
  '      currentTimeMillisUnsafe: () => nowMs,',
  '      currentTimeMillis: Effect.succeed(nowMs),',
  '      currentTimeNanosUnsafe: () => BigInt(nowMs) * 1_000_000n,',
  '      currentTimeNanos: Effect.succeed(BigInt(nowMs) * 1_000_000n),',
  '      monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),',
  '      monotonicTimeNanos: real.monotonicTimeNanos,',
  '      sleep: (duration) => real.sleep(duration),',
  '    })),',
  '  );',
  '',
].join('\n');

const MEMO_READ = [
  "import { Cache, Effect } from 'effect';",
  'const load = (id: string) => Effect.succeed(id);',
  'const makeItemCache = Cache.makeWith((id: string) => load(id), { capacity: 16 });',
  'export const program = Effect.gen(function* () {',
  '  const cache = yield* makeItemCache;',
  "  return yield* cache('a');",
  '});',
  '',
].join('\n');

const CACHE_IN_OP = [
  "import { Cache, Effect } from 'effect';",
  'const load = (id: string) => Effect.succeed(id);',
  'export const program = Effect.gen(function* () {',
  '  const cache = yield* Cache.makeWith((id: string) => load(id), { capacity: 4 });',
  "  return yield* Cache.get(cache, 'a');",
  '});',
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
const QUOTING_PLUGIN: ESLint.Plugin = {
  rules: { 'migrate-quote': quotingRule },
};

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
const MALFORMED_PLUGIN: ESLint.Plugin = {
  rules: { 'migrate-malformed': malformedRule },
};

const RETRY_TIMEOUT = [
  "import { Effect } from 'effect';",
  "export const program = Effect.retry(Effect.timeout(fetchRow, '1 second'), { times: 2 });",
  '',
].join('\n');

const RETRY_TIMEOUT_PIPE = [
  "import { Effect, pipe } from 'effect';",
  "export const program = pipe(fetchRow, Effect.timeout('1 second'), Effect.retry({ times: 2 }));",
  '',
].join('\n');

const RETRY_PLAIN = [
  "import { Effect } from 'effect';",
  'export const program = Effect.retry(fetchRow, { times: 2 });',
  '',
].join('\n');

const TAG_READ = [
  "import { Data } from 'effect';",
  "export class NotFound extends Data.TaggedError('NotFound')<{ readonly id: string }> {}",
  'export const isMissing = (e: NotFound): boolean =>',
  "  e._tag === 'NotFound';",
  "export const other = (x: { _tag: string }): boolean => x._tag === 'NotFound';",
  '',
].join('\n');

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
    const dir = await makeProject({
      'src/a.ts': EFFECT_A,
      'src/b.ts': EFFECT_B,
    });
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
    const dir = await makeProject({
      'src/a.ts': EFFECT_A,
      'src/b.ts': EFFECT_B,
    });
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
    const dir = await makeProject({
      'src/m.ts': "export const mark = 'flip-a';\n",
    });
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
    const dir = await makeProject({ 'src/a.ts': LEFTOVER_A });
    const plugin = await loadRealPlugin();
    const result = await runCodemod({ cwd: dir, files: ['src/a.ts'], plugin }, realPorts);
    expect(result.residual).toEqual([
      expect.objectContaining({
        rule: 'migrate-imports',
        messageId: 'fallbackModule',
        file: 'src/a.ts',
        line: 1,
        column: 10,
        key: 'Stream',
      }),
    ]);
    expect(await readFileText(dir, 'src/a.ts')).toBe(LEFTOVER_A);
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

  it('[codemod] a memo read site carries the Cache.makeWith key (T-1272)', async () => {
    const dir = await makeProject({ 'src/m.ts': MEMO_READ });
    const plugin = await loadRealPlugin();
    const result = await runCodemod({ cwd: dir, files: ['src/m.ts'], plugin }, realPorts);
    const known = new Set(MAPPING.map((entry) => entry.key));
    const applied = result.applied ?? [];
    const read = applied.find(
      (draft) =>
        draft.rule === 'migrate-cache' && draft.messageId === 'autoMemo' && draft.line === 5,
    );
    expect(read).toEqual(expect.objectContaining({ file: 'src/m.ts', key: 'Cache.makeWith' }));
    expect(applied.filter((draft) => draft.key === undefined || !known.has(draft.key))).toEqual([]);
  });

  it('[codemod] a retry over a deadline gets the idempotent mark (T-1177)', async () => {
    const dir = await makeProject({
      'src/a.ts': RETRY_TIMEOUT,
      'src/b.ts': RETRY_TIMEOUT_PIPE,
      'src/c.ts': RETRY_PLAIN,
    });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/a.ts', 'src/b.ts', 'src/c.ts'], plugin },
      realPorts,
    );
    for (const file of ['src/a.ts', 'src/b.ts']) {
      const text = await readFileText(dir, file);
      expect(text).toMatch(/retry\(idempotent\(timeout\(fetchRow, [\d_]+\)\), \{ times: 2,/);
      expect(text).toMatch(/import \{[^}]*\bidempotent\b[^}]*\} from '@better-effect\/core'/);
    }
    const plain = await readFileText(dir, 'src/c.ts');
    expect(plain).toContain('retry(fetchRow, { times: 2,');
    expect(plain).not.toContain('idempotent');
    const known = new Set(MAPPING.map((entry) => entry.key));
    expect((result.applied ?? []).filter((d) => d.key === undefined || !known.has(d.key))).toEqual(
      [],
    );
    const again = await runCodemod(
      { cwd: dir, files: ['src/a.ts', 'src/b.ts', 'src/c.ts'], plugin },
      realPorts,
    );
    expect(again.changedFiles).toEqual([]);
  });

  it('[codemod] a cache built in a generator is created once outside the op it becomes (T-1317)', async () => {
    const dir = await makeProject({ 'src/h.ts': CACHE_IN_OP });
    const plugin = await loadRealPlugin();
    const result = await runCodemod({ cwd: dir, files: ['src/h.ts'], plugin }, realPorts);
    const text = await readFileText(dir, 'src/h.ts');
    expect(text).not.toContain('use(memo(');
    expect(text).toContain("await use(cache('a'))");
    const memoAt = text.indexOf('const cache = memo(');
    expect(memoAt).toBeGreaterThan(-1);
    expect(memoAt).toBeLessThan(text.indexOf('export const program'));
    const draft = (result.applied ?? []).find(
      (entry) => entry.rule === 'migrate-cache' && entry.line === 4,
    );
    expect(draft).toEqual(expect.objectContaining({ file: 'src/h.ts', key: 'Cache.makeWith' }));
    const known = new Set(MAPPING.map((entry) => entry.key));
    expect((result.applied ?? []).filter((d) => d.key === undefined || !known.has(d.key))).toEqual(
      [],
    );
  });

  it("[codemod] a failure's tag read becomes name and its site keeps the Data.TaggedError key (T-1172)", async () => {
    const dir = await makeProject({ 'src/t.ts': TAG_READ });
    const plugin = await loadRealPlugin();
    const result = await runCodemod({ cwd: dir, files: ['src/t.ts'], plugin }, realPorts);
    const text = await readFileText(dir, 'src/t.ts');
    expect(text).toContain("class NotFound extends NamedError('NotFound')");
    expect(text).toContain("e.name === 'NotFound'");
    expect(text).toContain("x._tag === 'NotFound'");
    const read = (result.applied ?? []).find(
      (draft) => draft.rule === 'migrate-tagged-error' && draft.messageId === 'autoErrorTagRead',
    );
    expect(read).toEqual(expect.objectContaining({ file: 'src/t.ts', key: 'Data.TaggedError' }));
    const known = new Set(MAPPING.map((entry) => entry.key));
    expect((result.applied ?? []).filter((d) => d.key === undefined || !known.has(d.key))).toEqual(
      [],
    );
  });

  it('[codemod] a fixture clock layer derived from the real clock becomes fakeClock and stays put (T-1315)', async () => {
    const dir = await makeProject({ 'src/clock.ts': CLOCK_FIXTURE });
    const plugin = await loadRealPlugin();
    const first = await runCodemod({ cwd: dir, files: ['src/clock.ts'], plugin }, realPorts);
    const text = await readFileText(dir, 'src/clock.ts');
    expect(first.errors).toEqual([]);
    expect(first.residual).toEqual([]);
    expect(text).toContain("fakeClock({ now: nowMs, sleep: 'real' })");
    expect(text).not.toContain('Clock.Clock');
    expect(text).not.toContain('Layer.effect');
    const known = new Set(MAPPING.map((entry) => entry.key));
    const fake = (first.applied ?? []).find(
      (draft) => draft.rule === 'migrate-time' && draft.messageId === 'autoFakeClock',
    );
    expect(fake?.key !== undefined && known.has(fake.key)).toBe(true);
    const second = await runCodemod({ cwd: dir, files: ['src/clock.ts'], plugin }, realPorts);
    expect(second.changedFiles).toEqual([]);
    expect(second.residual).toEqual([]);
    expect(await readFileText(dir, 'src/clock.ts')).toBe(text);
  });

  it('[codemod] a diagnostic that names no mapping row keeps no invented mapping key (T-1002)', async () => {
    const dir = await makeProject({
      'src/q.ts': "export const x = 'todo-rewrite';\n",
    });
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
      expect.objectContaining({
        rule: 'migrate-malformed',
        messageId: '',
        key: undefined,
      }),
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
    const dir = await makeProject({
      'src/a.ts': EFFECT_A,
      'src/b.ts': EFFECT_B,
    });
    const plugin = await loadRealPlugin();
    await runCodemod({ cwd: dir, files: ['src/a.ts', 'src/b.ts'], plugin }, realPorts);
    for (const file of ['src/a.ts', 'src/b.ts']) {
      expect(await readFileText(dir, file)).not.toMatch(/todo/i);
    }
  });

  describe('import hygiene (T-1004)', () => {
    const DUP = [
      "import { airlock } from '@better-effect/core';",
      "import { Effect } from 'effect';",
      'export const plain = () => Effect.runPromise(Effect.succeed(1));',
      'export const a = airlock;',
      '',
    ].join('\n');

    /** A formatter stand-in that appends a marker line to every file argument. */
    const FAKE_FORMATTER =
      '#!/bin/sh\nfor f in "$@"; do case "$f" in -*) ;; *) echo "// formatted" >> "$f";; esac; done\n';
    const FAILING_FORMATTER = '#!/bin/sh\necho boom >&2\nexit 2\n';

    async function withBin(dir: string, name: string, script: string): Promise<void> {
      await writeTree(dir, { [`node_modules/.bin/${name}`]: script });
      await chmod(join(dir, 'node_modules', '.bin', name), 0o755);
    }

    it('[codemod] merges the added import into the existing import of the module', async () => {
      const dir = await makeProject({ 'src/d.ts': DUP });
      const plugin = await loadRealPlugin();
      const result = await runCodemod({ cwd: dir, files: ['src/d.ts'], plugin }, realPorts);
      const text = await readFileText(dir, 'src/d.ts');
      const coreLines = text.split('\n').filter((line) => line.includes("'@better-effect/core'"));
      expect(coreLines).toHaveLength(1);
      expect(coreLines[0]).toMatch(/airlock/);
      expect(coreLines[0]).toMatch(/\bop\b/);
      expect(coreLines[0]).toMatch(/\brun\b/);
      expect(result.formatter).toBe('none');
      expect(result.errors).toEqual([]);
    });

    it('[codemod] puts same-line imports on their own lines in a changed file', async () => {
      const dir = await makeProject({
        'src/s.ts': [
          "import type { A } from './x.ts'; import type { B } from './y.ts';",
          "import { Effect } from 'effect';",
          'export const plain = () => Effect.runPromise(Effect.succeed(1));',
          'export type T = [A, B];',
          '',
        ].join('\n'),
      });
      const plugin = await loadRealPlugin();
      await runCodemod({ cwd: dir, files: ['src/s.ts'], plugin }, realPorts);
      const lines = (await readFileText(dir, 'src/s.ts')).split('\n');
      expect(
        lines.filter((line) => line.startsWith('import ') && line.includes('; import ')),
      ).toEqual([]);
      expect(lines).toContain("import type { A } from './x.ts';");
      expect(lines).toContain("import type { B } from './y.ts';");
    });

    it('[codemod] runs the project oxfmt over the changed files only', async () => {
      const dir = await makeProject({
        'src/d.ts': DUP,
        'src/keep.ts': 'export const k = 1;\n',
      });
      await withBin(dir, 'oxfmt', FAKE_FORMATTER);
      const plugin = await loadRealPlugin();
      const result = await runCodemod(
        { cwd: dir, files: ['src/d.ts', 'src/keep.ts'], plugin },
        realPorts,
      );
      expect(result.formatter).toBe('oxfmt');
      expect(await readFileText(dir, 'src/d.ts')).toMatch(/\/\/ formatted\n$/);
      expect(await readFileText(dir, 'src/keep.ts')).toBe('export const k = 1;\n');
    });

    it('[codemod] prefers oxfmt over prettier', async () => {
      const dir = await makeProject({ 'src/d.ts': DUP });
      await withBin(dir, 'oxfmt', FAKE_FORMATTER);
      await withBin(dir, 'prettier', FAKE_FORMATTER);
      await writeTree(dir, { '.prettierrc': '{}' });
      const plugin = await loadRealPlugin();
      const result = await runCodemod({ cwd: dir, files: ['src/d.ts'], plugin }, realPorts);
      expect(result.formatter).toBe('oxfmt');
      expect((await readFileText(dir, 'src/d.ts')).match(/\/\/ formatted/g)).toHaveLength(1);
    });

    it('[codemod] runs prettier when the project has a prettier config', async () => {
      const dir = await makeProject({ 'src/d.ts': DUP, '.prettierrc': '{}\n' });
      await withBin(dir, 'prettier', FAKE_FORMATTER);
      const plugin = await loadRealPlugin();
      const result = await runCodemod({ cwd: dir, files: ['src/d.ts'], plugin }, realPorts);
      expect(result.formatter).toBe('prettier');
      expect(await readFileText(dir, 'src/d.ts')).toMatch(/\/\/ formatted\n$/);
    });

    it('[codemod] skips prettier when the project has no prettier config', async () => {
      const dir = await makeProject({ 'src/d.ts': DUP });
      await withBin(dir, 'prettier', FAKE_FORMATTER);
      const plugin = await loadRealPlugin();
      const result = await runCodemod({ cwd: dir, files: ['src/d.ts'], plugin }, realPorts);
      expect(result.formatter).toBe('none');
      expect(await readFileText(dir, 'src/d.ts')).not.toContain('// formatted');
    });

    it('[codemod] a failing formatter keeps the merged text, adds no error and is reported', async () => {
      const dir = await makeProject({ 'src/d.ts': DUP });
      await withBin(dir, 'oxfmt', FAILING_FORMATTER);
      const plugin = await loadRealPlugin();
      const result = await runCodemod({ cwd: dir, files: ['src/d.ts'], plugin }, realPorts);
      expect(result.errors).toEqual([]);
      expect(result.changedFiles).toEqual(['src/d.ts']);
      expect(result.formatError).toContain('boom');
      const text = await readFileText(dir, 'src/d.ts');
      expect(
        text.split('\n').filter((line) => line.includes("'@better-effect/core'")),
      ).toHaveLength(1);
    });

    it('[codemod] a second run changes nothing and does not run the formatter again', async () => {
      const dir = await makeProject({ 'src/d.ts': DUP });
      await withBin(dir, 'oxfmt', FAKE_FORMATTER);
      const plugin = await loadRealPlugin();
      await runCodemod({ cwd: dir, files: ['src/d.ts'], plugin }, realPorts);
      const first = await readFileText(dir, 'src/d.ts');
      const second = await runCodemod({ cwd: dir, files: ['src/d.ts'], plugin }, realPorts);
      expect(second.changedFiles).toEqual([]);
      expect(await readFileText(dir, 'src/d.ts')).toBe(first);
    });
  });
});
