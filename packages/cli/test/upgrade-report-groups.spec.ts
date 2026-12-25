import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import { upgrade } from '../src/upgrade.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  realPorts,
  loadMappingTable,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { BASE, fakes, world } from './support/upgrade-fakes.ts';
import { readReport, reportOf } from './support/upgrade-records.ts';

afterAll(cleanupProjects);

const DRAFT_BASE = {
  rule: 'migrate-run',
  messageID: 'direct',
  file: 'src/index.ts',
  line: 2,
  column: 20,
};

type AppliedDraft = NonNullable<CodemodResult['applied']>[number];

describe('[upgrade report groups from mapping rows] (T-1002)', () => {
  it('[upgrade] sites take group and target from their mapping row, unknown keys are unmapped', async () => {
    const codemod: CodemodResult = {
      passes: 1,
      changedFiles: ['src/index.ts'],
      maxPassesReached: false,
      errors: [],
      applied: [
        { ...DRAFT_BASE, key: 'Effect.runPromise', message: 'run it; see `run`' },
        {
          ...DRAFT_BASE,
          rule: 'migrate-pipe',
          messageID: 'pipe',
          line: 3,
          key: 'Function.pipe',
          message: 'see `#pipe`',
        },
      ],
      residual: [{ ...DRAFT_BASE, line: 4, key: 'Nope.nothing', message: 'no row' }],
    };
    const f = fakes({ codemod });
    const w = world();
    await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports));
    const report = reportOf(w);
    expect(report.summary.byGroup).toStrictEqual({ 'MG-01': 2, unmapped: 1 });
    expect(report.summary.byTarget['better-effect']).toBe(1);
    expect(report.summary.byTarget['native']).toBe(1);
    const sites = report.files.flatMap((file) => file.sites);
    expect(sites.find((site) => site.row.id === 'Nope.nothing')?.outcome).toBe('fallback');
  });

  it('[upgrade] sites of rows that emit a generated helper are counted as generated', async () => {
    const draft = (line: number, rule: string, key: string): AppliedDraft => ({
      ...DRAFT_BASE,
      rule,
      line,
      key,
      message: 'see the guide',
    });
    const codemod: CodemodResult = {
      passes: 1,
      changedFiles: ['src/index.ts'],
      maxPassesReached: false,
      errors: [],
      applied: [
        draft(2, 'migrate-combinators', 'Effect.flip'),
        draft(3, 'migrate-logging', 'Logger.layer'),
        draft(4, 'migrate-promise-interop', 'Effect.tryPromise'),
        draft(5, 'migrate-run', 'Effect.runPromise'),
        draft(6, 'migrate-time', 'Duration.millis'),
      ],
      residual: [],
    };
    const f = fakes({
      codemod,
      generated: ['airlocks/unknown.ts', 'src/migrated/flip.ts', 'src/migrated/log.ts'],
    });
    const w = world();
    await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports));
    const report = reportOf(w);
    expect(report.summary.byTarget['generated']).toBe(3);
    expect(report.summary.byTarget['better-effect']).toBe(1);
    expect(report.summary.byTarget['native']).toBe(1);
    const sites = report.files.flatMap((file) => file.sites);
    const moduleOf = (id: string): string | undefined =>
      sites.find((site) => site.row.id === id)?.to.module;
    expect(moduleOf('Effect.tryPromise')).toBe('airlocks/unknown.ts');
    expect(moduleOf('Effect.flip')).toBe('src/migrated/flip.ts');
    expect(moduleOf('Logger.layer')).toBe('src/migrated/log.ts');
  });

  it('[upgrade] a malformed draft is reported as unmapped and the run still completes', async () => {
    const codemod: CodemodResult = {
      passes: 1,
      changedFiles: [],
      maxPassesReached: false,
      errors: [],
      residual: [
        { rule: '', messageID: '', file: 'src/index.ts', line: 0, column: 0, key: '', message: '' },
      ],
    };
    const f = fakes({ codemod });
    const w = world();
    await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports));
    const report = reportOf(w);
    expect(report.problems).toStrictEqual([]);
    expect(report.summary.byGroup).toStrictEqual({ unmapped: 1 });
  });

  it(
    '[upgrade] the sample rule set leaves no site unmapped',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts': [
          "import { Context, Effect, Layer, pipe } from 'effect';",
          "import { TestClock } from 'effect/testing';",
          "export class Store extends Context.Service<Store, { readonly load: (id: string) => Effect.Effect<string> }>()('sample/Store') {}",
          'export const storeLayer: Layer.Layer<Store> = Layer.succeed(Store)({ load: (id) => Effect.succeed(id) });',
          'export const clock = TestClock.layer();',
          'export const go = () => pipe(Effect.succeed(1), Effect.map((n) => n + 1));',
          'export const plain = () => Effect.runPromise(Effect.succeed(1));',
          '',
        ].join('\n'),
      });
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      const plugin = await loadRealPlugin();
      const ports = {
        ...realPorts,
        git: {
          isClean: async () => Promise.resolve(true),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };
      await valueOfOp(
        upgrade(
          {
            ...BASE,
            cwd: dir,
            install: false,
            stages: {
              codemod: async (options, p) => valueOfOp(runCodemod({ ...options, plugin }, p)),
            },
          },
          ports,
        ),
      );
      const report = readReport(await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'));
      const table = await loadMappingTable();
      const sites = report.files.flatMap((file) => file.sites);
      expect(sites.length).toBeGreaterThan(0);
      expect(report.summary.byGroup['unmapped']).toBeUndefined();
      expect(sites.filter((site) => !table.has(site.row.id))).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
