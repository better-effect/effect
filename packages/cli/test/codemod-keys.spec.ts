import { afterAll, describe, expect, it } from '@rstest/core';
import type { ESLint, Rule } from 'eslint';
import { MAPPING } from '@better-effect/lint/internal';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { AFTER_B, EFFECT_A, EFFECT_B } from './support/codemod-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';

const draftWith = (fields: Readonly<Record<string, unknown>>): unknown =>
  expect.objectContaining(fields);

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

const CACHE_IN_OP = [
  "import { Cache, Effect } from 'effect';",
  'const load = (id: string) => Effect.succeed(id);',
  'export const program = Effect.gen(function* () {',
  '  const cache = yield* Cache.makeWith((id: string) => load(id), { capacity: 4 });',
  "  return yield* Cache.get(cache, 'a');",
  '});',
  '',
].join('\n');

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
  it(
    '[codemod] a retry over a deadline gets the idempotent mark (T-1177)',
    async () => {
      const dir = await makeProject({
        'src/a.ts': RETRY_TIMEOUT,
        'src/b.ts': RETRY_TIMEOUT_PIPE,
        'src/c.ts': RETRY_PLAIN,
      });
      const plugin = await loadRealPlugin();
      const result = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/a.ts', 'src/b.ts', 'src/c.ts'], plugin }, realPorts),
      );
      for (const file of ['src/a.ts', 'src/b.ts']) {
        const text = await readFileText(dir, file);
        expect(text).toMatch(/retry\(idempotent\(timeout\(fetchRow, [\d_]+\)\), \{ times: 2,/);
        expect(text).toMatch(
          /import \{[^}]*\bidempotent\b[^}]*\} from '@better-effect\/kit\/core'/,
        );
      }
      const plain = await readFileText(dir, 'src/c.ts');
      expect(plain).toContain('retry(fetchRow, { times: 2,');
      expect(plain).not.toContain('idempotent');
      const known = new Set(MAPPING.map((entry) => entry.key));
      expect(
        (result.applied ?? []).filter((d) => d.key === undefined || !known.has(d.key)),
      ).toStrictEqual([]);
      const again = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/a.ts', 'src/b.ts', 'src/c.ts'], plugin }, realPorts),
      );
      expect(again.changedFiles).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[codemod] [regression] a cache built in a generator is created once outside the op it becomes (T-1317)',
    async () => {
      const dir = await makeProject({ 'src/h.ts': CACHE_IN_OP });
      const plugin = await loadRealPlugin();
      const result = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/h.ts'], plugin }, realPorts),
      );
      const text = await readFileText(dir, 'src/h.ts');
      expect(text).not.toContain('use(memo(');
      expect(text).toContain("await use(cache('a'))");
      const memoAt = text.indexOf('const cache = memo(');
      expect(memoAt).toBeGreaterThan(-1);
      expect(memoAt).toBeLessThan(text.indexOf('export const program'));
      const draft = (result.applied ?? []).find(
        (entry) => entry.rule === 'migrate-cache' && entry.key === 'Cache.makeWith',
      );
      expect(draft).toStrictEqual(draftWith({ file: 'src/h.ts', key: 'Cache.makeWith' }));
      const known = new Set(MAPPING.map((entry) => entry.key));
      expect(
        (result.applied ?? []).filter((d) => d.key === undefined || !known.has(d.key)),
      ).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    "[codemod] a failure's tag read becomes name and its site keeps the Data.TaggedError key (T-1172)",
    async () => {
      const dir = await makeProject({ 'src/t.ts': TAG_READ });
      const plugin = await loadRealPlugin();
      const result = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/t.ts'], plugin }, realPorts),
      );
      const text = await readFileText(dir, 'src/t.ts');
      expect(text).toContain("class NotFound extends NamedError('NotFound')");
      expect(text).toContain("e.name === 'NotFound'");
      expect(text).toContain("x._tag === 'NotFound'");
      const read = (result.applied ?? []).find(
        (draft) => draft.rule === 'migrate-tagged-error' && draft.messageID === 'autoErrorTagRead',
      );
      expect(read).toStrictEqual(draftWith({ file: 'src/t.ts', key: 'Data.TaggedError' }));
      const known = new Set(MAPPING.map((entry) => entry.key));
      expect(
        (result.applied ?? []).filter((d) => d.key === undefined || !known.has(d.key)),
      ).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[codemod] a fixture clock layer derived from the real clock becomes fakeClock and stays put (T-1315)',
    async () => {
      const dir = await makeProject({ 'src/clock.ts': CLOCK_FIXTURE });
      const plugin = await loadRealPlugin();
      const first = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/clock.ts'], plugin }, realPorts),
      );
      const text = await readFileText(dir, 'src/clock.ts');
      expect(first.errors).toStrictEqual([]);
      expect(first.residual).toStrictEqual([]);
      expect(text).toContain("fakeClock({ now: nowMs, sleep: 'real' })");
      expect(text).not.toContain('Clock.Clock');
      expect(text).not.toContain('Layer.effect');
      const known = new Set(MAPPING.map((entry) => entry.key));
      const fake = (first.applied ?? []).find(
        (draft) => draft.rule === 'migrate-time' && draft.messageID === 'autoFakeClock',
      );
      expect(fake?.key !== undefined && known.has(fake.key)).toBe(true);
      const second = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/clock.ts'], plugin }, realPorts),
      );
      expect(second.changedFiles).toStrictEqual([]);
      expect(second.residual).toStrictEqual([]);
      expect(await readFileText(dir, 'src/clock.ts')).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[codemod] a diagnostic that names no mapping row keeps no invented mapping key (T-1002)',
    async () => {
      const dir = await makeProject({
        'src/q.ts': "export const x = 'todo-rewrite';\n",
      });
      const result = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/q.ts'], plugin: QUOTING_PLUGIN }, realPorts),
      );
      const known = new Set(MAPPING.map((entry) => entry.key));
      expect(result.errors).toStrictEqual([]);
      expect(result.applied).toHaveLength(1);
      const [applied] = result.applied ?? [];
      const key = applied?.key;
      expect(key === undefined || !known.has(key)).toBe(true);
      expect(key).toBeUndefined();
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[codemod] a malformed diagnostic becomes a draft with no key and never throws (T-1002)',
    async () => {
      const dir = await makeProject({ 'src/m.ts': 'export const m = 1;\n' });
      const result = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/m.ts'], plugin: MALFORMED_PLUGIN }, realPorts),
      );
      expect(result.errors).toStrictEqual([]);
      expect(result.residual).toStrictEqual([
        draftWith({
          rule: 'migrate-malformed',
          messageID: '',
          key: undefined,
        }),
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[codemod] a missing file is reported and the other files are still processed',
    async () => {
      const dir = await makeProject({ 'src/b.ts': EFFECT_B });
      const plugin = await loadRealPlugin();
      const result = await valueOfOp(
        runCodemod({ cwd: dir, files: ['src/gone.ts', 'src/b.ts'], plugin }, realPorts),
      );
      expect(result.errors.map((e) => e.file)).toStrictEqual(['src/gone.ts']);
      expect(result.changedFiles).toStrictEqual(['src/b.ts']);
      expect(await readFileText(dir, 'src/b.ts')).toBe(AFTER_B);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[codemod] no TODO comment is ever written to a rewritten tree',
    async () => {
      const dir = await makeProject({
        'src/a.ts': EFFECT_A,
        'src/b.ts': EFFECT_B,
      });
      const plugin = await loadRealPlugin();
      await valueOfOp(runCodemod({ cwd: dir, files: ['src/a.ts', 'src/b.ts'], plugin }, realPorts));
      for (const file of ['src/a.ts', 'src/b.ts']) {
        expect(await readFileText(dir, file)).not.toMatch(/todo/i);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
