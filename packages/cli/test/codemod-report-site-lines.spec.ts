import { afterAll, describe, expect, it } from '@rstest/core';
import type { ESLint, Rule } from 'eslint';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import { loadMappingTable } from '../src/mapping-table.ts';
import { resolveSite } from '../src/report-sites.ts';
import { buildReport } from '../src/report.ts';
import { upgrade } from '../src/upgrade.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { parts } from './support/report-fixtures.ts';
import { BASE, CWD, fakes, world } from './support/upgrade-fakes.ts';
import { fieldOf, reportOf } from './support/upgrade-records.ts';

afterAll(cleanupProjects);

const GROWN = '// grown\n';
const grownIn = (text: string): number => text.split(GROWN).length - 1;

const growRule: Rule.RuleModule = {
  meta: { type: 'problem', fixable: 'code', schema: [], messages: { grow: 'add one line' } },
  create: (context) => ({
    Program(node) {
      if (grownIn(context.sourceCode.text) >= 25) return;
      context.report({
        node,
        messageId: 'grow',
        fix: (fixer) => fixer.insertTextBeforeRange([0, 0], GROWN),
      });
    },
  }),
};

const GROWN_BEFORE: Readonly<Record<string, number>> = { siteA: 0, siteB: 10, siteC: 20 };

const markRule: Rule.RuleModule = {
  meta: { type: 'problem', fixable: 'code', schema: [], messages: { mark: 'rename the site' } },
  create: (context) => ({
    Identifier(node) {
      const needed = GROWN_BEFORE[node.name];
      if (needed === undefined || grownIn(context.sourceCode.text) < needed) return;
      context.report({
        node,
        messageId: 'mark',
        fix: (fixer) => fixer.replaceText(node, node.name.replace('site', 'done')),
      });
    },
  }),
};

const THREE_PASSES: ESLint.Plugin = {
  rules: { 'migrate-grow': growRule, 'migrate-mark': markRule },
};

const MARKED = `export const first = 1;
export const siteA = first;
export const siteB = first;
export const siteC = first;
`;

const KEY = `import { Data, Effect } from 'effect';
export class Refused extends Data.TaggedError('Refused')<{ readonly message: string }> {}
export const requireKey = Effect.fn('requireKey')(function* (value: string | undefined) {
  const key = (value ?? '').trim();
  if (key === '') {
    return yield* new Refused({ message: 'empty' });
  }
  return key;
});
`;

const LATER = `import {
  Data,
  Effect,
} from 'effect';
import { expect, it } from './harness.ts';
import { requireKey } from './key.ts';

export class Local extends Data.TaggedError('Local')<{ readonly message: string }> {}
export const local = Effect.fn('local')(function* (value: string | undefined) {
  if (value === undefined) {
    return yield* new Local({ message: 'none' });
  }
  return value;
});

it('trims a key', () => {
  expect(Effect.runSync(requireKey(' a '))).toBe('a');
  expect(Effect.runSync(requireKey(' b '))).toBe('b');
});
`;

interface Migrated {
  readonly dir: string;
  readonly result: CodemodResult;
}

async function migrate(
  files: Readonly<Record<string, string>>,
  plugin: ESLint.Plugin,
): Promise<Migrated> {
  const dir = await makeProject({ ...files, 'package.json': '{}' });
  await linkWorkspace(dir, ['core', 'wire']);
  const options = { cwd: dir, files: Object.keys(files), plugin };
  return { dir, result: await valueOfOp(runCodemod(options, realPorts)) };
}

async function rowsOf({ dir, result }: Migrated, file: string, messageID: string) {
  const lines = (await readFileText(dir, file)).split('\n');
  return (result.applied ?? [])
    .filter((site) => site.file === file && site.messageID === messageID)
    .map((site) => [site.line, site.column, lines[site.line - 1]]);
}

describe('a report row names a line of the final text', () => {
  it(
    '[SLN-06] sites of three passes point at their lines of the final text',
    async () => {
      const migrated = await migrate({ 'src/m.ts': MARKED }, THREE_PASSES);
      expect(await rowsOf(migrated, 'src/m.ts', 'mark')).toStrictEqual([
        [27, 14, 'export const doneA = first;'],
        [28, 14, 'export const doneB = first;'],
        [29, 14, 'export const doneC = first;'],
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SLN-07] a site that the migrate rules first fix in pass 2 points at its call',
    async () => {
      const files = { 'src/key.ts': KEY, 'src/later.test.ts': LATER };
      const migrated = await migrate(files, await loadRealPlugin());
      expect(await rowsOf(migrated, 'src/later.test.ts', 'autoRun')).toStrictEqual([
        [14, 10, "  expect(unwrap(await run(requireKey(' a '), {}))).toBe('a');"],
        [15, 10, "  expect(unwrap(await run(requireKey(' b '), {}))).toBe('b');"],
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[SLN-08] rows follow an edit of a stage after the codemod', async () => {
    const site = { rule: 'migrate-run', messageID: 'direct', file: 'src/index.ts', line: 2 };
    const codemod: CodemodResult = {
      passes: 1,
      changedFiles: ['src/index.ts'],
      maxPassesReached: false,
      errors: [],
      applied: [{ ...site, column: 18, key: 'Effect.runPromise', message: 'see `run`' }],
      residual: [{ ...site, column: 1, key: 'Nope.nothing', message: 'no row' }],
    };
    const fake = world();
    const compose = async () => {
      const path = `${CWD}/src/index.ts`;
      fake.files.set(path, `// one\n// two\n${fake.files.get(path) ?? ''}`);
      return Promise.resolve({ changedFiles: ['src/index.ts'], entries: [], fallbacks: [] });
    };
    const stages = { ...fakes({ codemod }).stages, compose };
    await valueOfOp(upgrade({ ...BASE, stages }, fake.ports));
    const sites = reportOf(fake).files.flatMap((file) => file.sites);
    expect(sites.map((row) => [fieldOf(row, 'id'), fieldOf(row, 'line')])).toStrictEqual([
      ['src/index.ts:4:1', 4],
      ['src/index.ts:4:18', 4],
    ]);
  });

  it(
    '[SLN-09] the ids of a file with sites of three passes are unique',
    async () => {
      const { result } = await migrate({ 'src/m.ts': MARKED }, THREE_PASSES);
      const table = await valueOfOp(loadMappingTable());
      const sites = (result.applied ?? []).map(
        (draft) => resolveSite(draft, 'applied', table, []).site,
      );
      const ids = buildReport(parts({ sites })).files.flatMap((file) =>
        file.sites.map((site) => site.id),
      );
      expect(ids).toHaveLength(6);
      expect(new Set(ids).size).toBe(6);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SLN-10] [regression] a second run changes nothing and lists no rewritten site',
    async () => {
      const { dir, result } = await migrate({ 'src/m.ts': MARKED }, THREE_PASSES);
      expect(result.changedFiles).toStrictEqual(['src/m.ts']);
      const text = await readFileText(dir, 'src/m.ts');
      const options = { cwd: dir, files: ['src/m.ts'], plugin: THREE_PASSES };
      const second = await valueOfOp(runCodemod(options, realPorts));
      expect(second.changedFiles).toStrictEqual([]);
      expect(second.applied).toStrictEqual([]);
      expect(await readFileText(dir, 'src/m.ts')).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
