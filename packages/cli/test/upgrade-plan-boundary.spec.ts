import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { planDependencies } from '../src/deps.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import { DEFAULT_STAGES, upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import { runPlan } from '../src/upgrade/plan.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  loadRealPlugin,
  writeTree,
} from './support/project.ts';
import {
  CLEAN_CHECK,
  FILES,
  PORTS,
  entriesOf,
  optionsFor,
  planWith,
  project,
  realOptions,
  recorder,
  stagesWith,
  withBin,
  withFs,
  writingScript,
} from './support/upgrade-plan-boundary.ts';

afterAll(cleanupProjects);

describe('upgrade --plan write boundary', () => {
  it(
    '[UPB-01] UP-18 an inherited outDir above the project is never written to',
    async () => {
      const sample = await project(
        {
          ...FILES,
          'tsconfig.json': JSON.stringify({
            extends: '../base.json',
            include: ['src', 'airlocks'],
          }),
        },
        {
          'base.json': JSON.stringify({
            compilerOptions: {
              strict: true,
              module: 'nodenext',
              allowImportingTsExtensions: true,
              noEmit: true,
              outDir: 'out',
              tsBuildInfoFile: 'out/build.tsbuildinfo',
            },
          }),
          'out/sentinel.txt': 'original\n',
        },
      );

      const result = await planWith(sample);

      expect(result.exitCode).toBe(0);
      expect(await entriesOf(join(sample.top, 'out'))).toStrictEqual(['sentinel.txt']);
      expect(await readFile(join(sample.top, 'out', 'sentinel.txt'), 'utf8')).toBe('original\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-02] UP-18 a plan needs no process, so the project formatter and its config never run',
    async () => {
      const sample = await project();
      const sentinel = join(sample.top, 'ran.txt');
      await withBin(sample.dir, writingScript(sentinel));
      await writeTree(sample.dir, {
        'prettier.config.cjs': `require('node:fs').writeFileSync(${JSON.stringify(sentinel)}, 'config');\nmodule.exports = {};\n`,
      });
      const recorded = recorder();

      const result = await planWith(sample, { ...PORTS, exec: recorded.exec });

      expect(result.exitCode).toBe(0);
      expect(recorded.calls).toStrictEqual([]);
      expect(await nodeFs.exists(sentinel)).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('upgrade --plan stage set', () => {
  it(
    '[UPB-03] UP-19 repair, check, polish and harness never run and the other stages do in order',
    async () => {
      const sample = await project();
      const ran: string[] = [];
      const installs: (boolean | undefined)[] = [];
      const recorded = recorder();
      const plugin = await loadRealPlugin();
      const unexpected = (name: string) => async (): Promise<never> => {
        ran.push(name);
        return Promise.reject(new Error(`${name} ran`));
      };
      const stages = await stagesWith({
        init: async (...args) => {
          ran.push('init');
          return DEFAULT_STAGES.init(...args);
        },
        appLayout: async (...args) => {
          ran.push('appLayout');
          return DEFAULT_STAGES.appLayout(...args);
        },
        codemod: async (options, ports) => {
          ran.push('codemod');
          return DEFAULT_STAGES.codemod({ ...options, plugin }, ports);
        },
        compose: async () => {
          ran.push('compose');
          return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
        },
        generate: async () => {
          ran.push('generate');
          return Promise.resolve([]);
        },
        planDependencies: (info, used, source, options) => {
          ran.push('planDependencies');
          installs.push(options?.install);
          return planDependencies(info, used, source, options);
        },
        applyDependencies: async (_info, plan) => {
          ran.push('applyDependencies');
          return Promise.resolve({
            changes: plan.changes,
            installCode: undefined,
            installOutput: '',
            exitCode: 0,
          });
        },
        repair: unexpected('repair'),
        check: unexpected('check'),
        polish: unexpected('polish'),
        harness: unexpected('harness'),
      });
      const options: UpgradeOptions = {
        ...optionsFor(sample.dir, stages),
        polish: {
          harness: {
            name: 'claude-code',
            promptFile: 'prompt.md',
            promptHash: 'hash',
            version: unexpected('harness version'),
            fix: unexpected('harness fix'),
          },
        },
      };

      const result = await valueOfOp(runPlan(options, { ...PORTS, exec: recorded.exec }, 'text'));

      expect(result.exitCode).toBe(0);
      expect(ran).toStrictEqual([
        'init',
        'appLayout',
        'codemod',
        'compose',
        'generate',
        'planDependencies',
        'applyDependencies',
      ]);
      expect(installs).toStrictEqual([false]);
      expect(recorded.calls).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-04] UP-19 a plan never looks for the formatter binary',
    async () => {
      const sample = await project();
      await withBin(sample.dir, writingScript(join(sample.top, 'ran.txt')));
      const asked: string[] = [];
      const recorded = recorder();
      const ports: Ports = {
        ...withFs({
          exists: async (path) => {
            asked.push(path);
            return nodeFs.exists(path);
          },
        }),
        exec: recorded.exec,
      };

      const result = await planWith(sample, ports);

      expect(result.exitCode).toBe(0);
      expect(asked.filter((path) => path.includes('node_modules/.bin/'))).toStrictEqual([]);
      expect(recorded.calls).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-05][regression] UP-19 upgrade without --plan still formats with the project formatter',
    async () => {
      const sample = await project();
      await withBin(sample.dir, '#!/bin/sh\nexit 0\n');
      const recorded = recorder();
      const options = realOptions(
        sample.dir,
        await stagesWith({
          repair: async () =>
            Promise.resolve({
              rounds: 0,
              changedFiles: [],
              remaining: [],
              unknownFailureSites: [],
              exitCode: 0,
            }),
          check: async () => Promise.resolve(CLEAN_CHECK),
        }),
      );

      await valueOfOp(
        upgrade({ ...options, install: false, bench: false }, { ...PORTS, exec: recorded.exec }),
      );

      expect(recorded.calls.some((call) => call.includes('oxfmt'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
