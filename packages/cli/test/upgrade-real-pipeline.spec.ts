import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { upgrade } from '../src/upgrade.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  loadMappingTable,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { BASE } from './support/upgrade-fakes.ts';
import { countOf, dependenciesOf, fieldOf, readReport } from './support/upgrade-records.ts';

afterAll(cleanupProjects);

describe('[upgrade]', () => {
  it(
    '[upgrade] [regression] the real pipeline migrates a small project',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts':
          "import { Effect } from 'effect';\nexport const plain = () => Effect.runPromise(Effect.succeed(1));\n",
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
      const code = await valueOfOp(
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
      expect(code).toBe(0);
      expect(await readFileText(dir, 'src/index.ts')).not.toContain("from 'effect'");
      const manifest: unknown = JSON.parse(await readFileText(dir, 'package.json'));
      expect(dependenciesOf(manifest)['@better-effect/core']).toBeDefined();
      expect(dependenciesOf(manifest)['@better-effect/kit']).toBeDefined();
      expect(dependenciesOf(manifest)['effect']).toBeUndefined();
      const report: unknown = JSON.parse(
        await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'),
      );
      expect(report).toMatchObject({ exitCode: 0, problems: [] });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[upgrade] the report counts rewritten sites as exact, inferred or defaulted',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts':
          "import { Effect } from 'effect';\nexport const plain = () => Effect.runPromise(Effect.succeed(1));\n",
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
      expect(await readFileText(dir, 'src/index.ts')).not.toContain("from 'effect'");
      const report: unknown = JSON.parse(
        await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'),
      );
      const summary = fieldOf(report, 'summary');
      const byOutcome = fieldOf(summary, 'byOutcome');
      const applied =
        countOf(byOutcome, 'exact') +
        countOf(byOutcome, 'inferred') +
        countOf(byOutcome, 'defaulted');
      expect(applied).toBeGreaterThan(0);
      expect(countOf(summary, 'sites')).toBeGreaterThanOrEqual(applied);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('[upgrade real mapping]', () => {
  it(
    '[upgrade] the report uses the real mapping rows and hash',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts':
          "import { Effect } from 'effect';\nexport const plain = () => Effect.runPromise(Effect.succeed(1));\n",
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
      expect(sites.map((site) => site.group)).not.toContain('codemod');
      const known = sites.filter((site) => table.has(site.row.id));
      expect(known.length).toBeGreaterThan(0);
      for (const site of known) {
        const row = table.get(site.row.id);
        expect([site.group, site.outcome, site.confidence]).toStrictEqual([
          row?.group,
          row?.outcome,
          row?.confidence,
        ]);
      }
      expect(fieldOf(fieldOf(report, 'tool'), 'mappingsHash')).toMatch(/^[0-9a-f]{8,}$/);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
