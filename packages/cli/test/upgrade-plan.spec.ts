import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { main } from '../src/main.ts';
import type { Ports } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  loadRealPlugin,
} from './support/project.ts';
import {
  BY_OUTCOME,
  CHANGES,
  EFFECT_SITE,
  FILES,
  IGNORE_NOTE,
  PLAIN_FILES,
  PORTS,
  SAME_STAGE_SET,
  SETUP_CHANGES,
  byFile,
  capture,
  changesBetween,
  field,
  json,
  keysOf,
  listOf,
  optionsFor,
  packageChanges,
  parse,
  planOf,
  project,
  realOptions,
  row,
  snapshot,
  tree,
} from './support/upgrade-plan-fixture.ts';

afterAll(cleanupProjects);

describe('upgrade --plan', () => {
  it(
    '[UPLN-01] UP-01 the text plan lists what a run would do and writes nothing',
    async () => {
      const sample = await project();
      const before = await snapshot(sample);
      const c = capture(sample.dir);

      const code = await valueOfOp(main(['upgrade', '--plan'], c.io));

      const text = c.out.join('');
      expect(code).toBe(0);
      expect(text.trimStart().startsWith('{')).toBe(false);
      const parts = [
        ...CHANGES.map((entry) => entry.file),
        'MG-01',
        '@better-effect/core',
        '@better-effect/wire',
        'effect',
        '3.0.0',
      ];
      expect(parts.filter((part) => !text.includes(part))).toStrictEqual([]);
      const generated = ['airlocks/unknown.ts', 'src/policies.ts'];
      expect(generated.filter((path) => text.split(path).length < 3)).toStrictEqual([]);
      for (const [outcome, count] of Object.entries(BY_OUTCOME)) {
        expect(text).toMatch(new RegExp(`${outcome}\\D+${String(count)}`, 'u'));
      }
      expect(text).toMatch(/install/iu);
      expect(text.endsWith('\n')).toBe(true);
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-02] UP-02 --json prints one object with a fixed key order and the same bytes on a rerun',
    async () => {
      const sample = await project();
      const first = capture(sample.dir);
      const second = capture(sample.dir);

      expect(await valueOfOp(main(['upgrade', '--plan', '--json'], first.io))).toBe(0);
      expect(await valueOfOp(main(['upgrade', '--plan', '--json'], second.io))).toBe(0);

      const text = first.out.join('');
      const plan = parse(text);
      expect(second.out.join('')).toBe(text);
      expect(keysOf(plan)).toStrictEqual([
        'files',
        'sites',
        'groups',
        'packages',
        'generated',
        'notes',
      ]);
      expect(keysOf(field(plan, 'sites'))).toStrictEqual(['total', 'byOutcome']);
      expect(keysOf(listOf(field(plan, 'files'))[0])).toStrictEqual(['file', 'change', 'sites']);
      expect(field(plan, 'files')).toStrictEqual(CHANGES);
      expect(field(plan, 'sites')).toStrictEqual({ total: 1, byOutcome: BY_OUTCOME });
      expect(field(plan, 'groups')).toStrictEqual({ 'MG-01': 1 });
      const anyVersion: unknown = expect.any(String);
      expect(field(plan, 'packages')).toStrictEqual({
        added: [
          { name: '@better-effect/core', version: anyVersion, dev: false },
          { name: '@better-effect/wire', version: anyVersion, dev: false },
        ],
        removed: [{ name: 'effect', version: '3.0.0' }],
      });
      expect(field(plan, 'generated')).toStrictEqual({
        airlocks: ['airlocks/unknown.ts'],
        helpers: [],
        policies: 'src/policies.ts',
      });
      expect(field(plan, 'notes')).toContain(IGNORE_NOTE);
      expect(listOf(field(plan, 'notes')).filter((note) => typeof note !== 'string')).toStrictEqual(
        [],
      );

      const existingPolicies = await project({
        ...FILES,
        'src/policies.ts': 'export const policies = [] as const;\n',
      });
      const existingPlan = await planOf(await optionsFor(existingPolicies.dir));
      expect(existingPlan.exitCode).toBe(0);
      expect(field(existingPlan.plan, 'generated')).toStrictEqual({
        airlocks: ['airlocks/unknown.ts'],
        helpers: [],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-03] UP-03 the plan names the files, generated paths and packages of the real run',
    async () => {
      const planned = await project();
      const real = await project();
      const before = await tree(real.dir);
      const manifestBefore = await json(real.dir, 'package.json');

      const { exitCode, plan } = await planOf(await optionsFor(planned.dir, SAME_STAGE_SET));
      const code = await valueOfOp(upgrade(await realOptions(real.dir, SAME_STAGE_SET), PORTS));

      expect(exitCode).toBe(0);
      expect(code).toBe(0);
      expect(
        listOf(field(plan, 'files')).map((entry) => ({
          file: field(entry, 'file'),
          change: field(entry, 'change'),
        })),
      ).toStrictEqual(changesBetween(before, await tree(real.dir)));
      const report = await json(real.dir, 'be-migration/report.json');
      expect(field(plan, 'generated')).toStrictEqual(field(report, 'generated'));
      expect(field(plan, 'packages')).toStrictEqual(
        packageChanges(manifestBefore, await json(real.dir, 'package.json')),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-04] UP-03 a file that a stage removes is listed as removed',
    async () => {
      const sample = await project();
      const plugin = await loadRealPlugin();
      const options = await optionsFor(sample.dir, {
        codemod: async (input, ports) => {
          const result = await valueOfOp(runCodemod({ ...input, plugin }, ports));
          await ports.fs.remove(join(input.cwd, 'src', 'other.ts'));
          return result;
        },
      });

      const { exitCode, plan } = await planOf(options);

      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(
        byFile([...CHANGES, row('src/other.ts', 'removed')]),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-05] UP-03 a wildcard ignore pattern lists .gitignore and warns that upgrade may leave it',
    async () => {
      const sample = await project({ ...FILES, '.gitignore': 'node_modules/\n*.jsonl\n' });

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      expect(listOf(field(plan, 'files'))[0]).toStrictEqual(row('.gitignore', 'changed'));
      expect(field(plan, 'notes')).toContain(IGNORE_NOTE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-06] UP-03 an exact ignore line needs no change and no warning',
    async () => {
      const sample = await project({
        ...FILES,
        '.gitignore': 'node_modules/\r\nbe-check.jsonl\r\n',
      });

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(CHANGES.slice(1));
      expect(field(plan, 'notes')).not.toContain(IGNORE_NOTE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-07] UP-04 uncommitted and untracked files count, and a dirty tree does not stop the plan',
    async () => {
      const sample = await project({ ...FILES, 'src/untracked.ts': EFFECT_SITE });
      const dirty: Ports = {
        ...PORTS,
        git: {
          isClean: async () => Promise.resolve(false),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir), dirty);

      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(
        byFile([...CHANGES, row('src/untracked.ts', 'changed', 1)]),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-08] UP-05 a project without Effect code lists only the setup and dependency edits',
    async () => {
      const sample = await project(PLAIN_FILES);
      const real = await project(PLAIN_FILES);
      const manifestBefore = await json(real.dir, 'package.json');

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir, SAME_STAGE_SET));
      await valueOfOp(upgrade(await realOptions(real.dir, SAME_STAGE_SET), PORTS));

      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(SETUP_CHANGES);
      expect(field(plan, 'sites')).toStrictEqual({
        total: 0,
        byOutcome: { exact: 0, inferred: 0, defaulted: 0, fallback: 0 },
      });
      expect(field(plan, 'groups')).toStrictEqual({});
      expect(field(plan, 'packages')).toStrictEqual(
        packageChanges(manifestBefore, await json(real.dir, 'package.json')),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-09] UP-07 an existing be-migration folder stays byte-identical and is not read as the result',
    async () => {
      const sample = await project({
        ...FILES,
        'be-migration/report.json': '{"summary":{"sites":99}}\n',
        'be-migration/notes.txt': 'kept\n',
      });
      const before = await snapshot(sample);

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      expect(field(field(plan, 'sites'), 'total')).toBe(1);
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-10] UP-08 a tsconfig that extends a file above the project plans the sites of the real run',
    async () => {
      const files = {
        ...FILES,
        'tsconfig.json': JSON.stringify({ extends: '../base.json', include: ['src', 'airlocks'] }),
      };
      const planned = await project(files, { 'base.json': FIXTURE_TSCONFIG });
      const real = await project(files, { 'base.json': FIXTURE_TSCONFIG });

      const { exitCode, plan } = await planOf(await optionsFor(planned.dir, SAME_STAGE_SET));
      await valueOfOp(upgrade(await realOptions(real.dir, SAME_STAGE_SET), PORTS));

      const report = await json(real.dir, 'be-migration/report.json');
      expect(exitCode).toBe(0);
      expect(field(plan, 'sites')).toStrictEqual({
        total: field(field(report, 'summary'), 'sites'),
        byOutcome: field(field(report, 'summary'), 'byOutcome'),
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('upgrade --plan notes', () => {
  it(
    '[UPLN-18] UP-12 type errors do not change the exit code, and one note names the omitted stages',
    async () => {
      const sample = await project({ ...FILES, 'src/bad.ts': "export const n: number = 'x';\n" });

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      const stages = ['repair', 'check', 'format', 'polish', 'harness'];
      const naming = listOf(field(plan, 'notes'))
        .map(String)
        .filter((note) => stages.every((stage) => note.includes(stage)));
      expect(naming.map(() => 'named')).toStrictEqual(['named']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
