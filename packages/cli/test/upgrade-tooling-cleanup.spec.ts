import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies } from '../src/deps.ts';
import type { DependencyOutcome } from '../src/deps-types.ts';
import type { Exec, Ports } from '../src/ports.ts';
import { buildReport, renderMarkdown } from '../src/report.ts';
import type { ReportParts } from '../src/report-model.ts';
import type { ToolingChange } from '../src/types.ts';
import { isManifest, readJSON } from './support/json-read.ts';
import { containing } from './support/matchers.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const LS = '@effect/language-service';

function manifest(scripts: Readonly<Record<string, string>> | undefined, withLs = true): string {
  return `${JSON.stringify(
    {
      name: 'fw',
      version: '1.0.0',
      ...(scripts === undefined ? {} : { scripts }),
      devDependencies: { typescript: '^5.9.0', ...(withLs ? { [LS]: '^0.79.0' } : {}) },
    },
    null,
    2,
  )}\n`;
}

const okExec: Exec = { run: async () => Promise.resolve({ code: 0, stdout: '', stderr: '' }) };
const portsWith = (exec: Exec): Ports => ({ ...realPorts, exec });

async function upgradeDeps(
  files: Readonly<Record<string, string>>,
  exec: Exec = okExec,
): Promise<{ dir: string; outcome: DependencyOutcome }> {
  const dir = await makeProject(files);
  const project = await projectInfo(dir);
  const plan = planDependencies(project, [], { kind: 'registry' }, { install: false });
  const outcome = await valueOfOp(applyDependencies(project, plan, portsWith(exec)));
  return { dir, outcome };
}

async function scriptsOf(dir: string): Promise<Record<string, string> | undefined> {
  const text = await readFileText(dir, 'package.json');
  return readJSON(text, isManifest, 'package.json').scripts;
}

const toolingOf = (outcome: DependencyOutcome): readonly ToolingChange[] => outcome.tooling ?? [];

const TSCONFIG_OTHER = `{
  // project options
  "compilerOptions": {
    "strict": true,
    "plugins": [
      // editor diagnostics
      { "name": "@effect/language-service" },
      { "name": "other" }
    ]
  }
}
`;

describe('upgrade tooling cleanup', () => {
  it('[tooling] a script that is only the binary is removed', async () => {
    const { dir, outcome } = await upgradeDeps({
      'package.json': manifest({ prepare: 'effect-language-service patch', test: 'vitest run' }),
    });
    expect(await scriptsOf(dir)).toStrictEqual({ test: 'vitest run' });
    expect(toolingOf(outcome)).toContainEqual(
      containing({ kind: 'script-removed', name: 'prepare', file: 'package.json' }),
    );
  });

  it('[tooling] a script that runs the binary through a package runner is removed', async () => {
    const { dir } = await upgradeDeps({
      'package.json': manifest({ setup: 'pnpm exec effect-language-service patch', a: 'b' }),
    });
    expect(await scriptsOf(dir)).toStrictEqual({ a: 'b' });
  });

  it('[tooling] the binary segment of an && chain is stripped', async () => {
    const { dir, outcome } = await upgradeDeps({
      'package.json': manifest({ prepare: 'husky && effect-language-service patch' }),
    });
    expect(await scriptsOf(dir)).toStrictEqual({ prepare: 'husky' });
    expect(toolingOf(outcome)).toContainEqual(
      containing({
        kind: 'script-changed',
        name: 'prepare',
        before: 'husky && effect-language-service patch',
        after: 'husky',
      }),
    );
  });

  it('[tooling] a script that mixes the binary with other operators is left and reported', async () => {
    const { dir, outcome } = await upgradeDeps({
      'package.json': manifest({ prepare: 'effect-language-service patch || true' }),
    });
    expect(await scriptsOf(dir)).toStrictEqual({
      prepare: 'effect-language-service patch || true',
    });
    expect(toolingOf(outcome)).toContainEqual(containing({ kind: 'script-left', name: 'prepare' }));
  });

  it('[tooling] an empty scripts map is dropped', async () => {
    const { dir } = await upgradeDeps({
      'package.json': manifest({ prepare: 'effect-language-service patch' }),
    });
    expect(JSON.parse(await readFileText(dir, 'package.json'))).not.toHaveProperty('scripts');
  });

  it('[tooling] the tsconfig plugin entry is removed and comments stay', async () => {
    const { dir, outcome } = await upgradeDeps({
      'package.json': manifest(undefined),
      'tsconfig.json': TSCONFIG_OTHER,
    });
    const text = await readFileText(dir, 'tsconfig.json');
    expect(text).not.toContain(LS);
    expect(text).toContain('// project options');
    expect(text).toContain('{ "name": "other" }');
    expect(text).toContain('"strict": true,');
    expect(toolingOf(outcome)).toContainEqual(
      containing({ kind: 'tsconfig-plugin-removed', name: LS, file: 'tsconfig.json' }),
    );
  });

  it('[tooling] a plugins array that only held the entry is removed whole', async () => {
    const { dir } = await upgradeDeps({
      'package.json': manifest(undefined),
      'tsconfig.json': `{\n  "compilerOptions": {\n    "strict": true,\n    "plugins": [{ "name": "${LS}" }]\n  }\n}\n`,
    });
    const text = await readFileText(dir, 'tsconfig.json');
    expect(text).not.toContain('plugins');
    expect(JSON.parse(text)).toStrictEqual({ compilerOptions: { strict: true } });
  });

  it('[tooling] nothing changes without the tooling package', async () => {
    const original = manifest({ prepare: 'effect-language-service patch' }, false);
    const { dir, outcome } = await upgradeDeps({
      'package.json': original,
      'tsconfig.json': TSCONFIG_OTHER,
    });
    expect(await readFileText(dir, 'package.json')).toBe(original);
    expect(await readFileText(dir, 'tsconfig.json')).toBe(TSCONFIG_OTHER);
    expect(toolingOf(outcome)).toStrictEqual([]);
  });

  it('[tooling] the install step does not see the removed script', async () => {
    const dir = await makeProject({
      'package.json': manifest({ prepare: 'effect-language-service patch' }),
    });
    let seen: string | undefined;
    const exec: Exec = {
      run: async () => {
        seen = await readFileText(dir, 'package.json');
        return { code: 0, stdout: '', stderr: '' };
      },
    };
    const project = await projectInfo(dir);
    const plan = planDependencies(project, [], { kind: 'registry' }, { install: true });
    await valueOfOp(applyDependencies(project, plan, portsWith(exec)));
    expect(seen).toBeDefined();
    expect(seen).not.toContain('effect-language-service');
    expect(join(dir, 'package.json')).toContain(dir);
  });

  it('[tooling] the report names every removal', () => {
    const tooling: readonly ToolingChange[] = [
      {
        kind: 'script-removed',
        file: 'package.json',
        name: 'prepare',
        before: 'effect-language-service patch',
        reason: 'only called @effect/language-service',
      },
      {
        kind: 'script-changed',
        file: 'package.json',
        name: 'setup',
        before: 'a && effect-language-service patch',
        after: 'a',
        reason: 'called @effect/language-service',
      },
      {
        kind: 'tsconfig-plugin-removed',
        file: 'tsconfig.json',
        name: LS,
        before: LS,
        reason: 'plugin of a removed package',
      },
      {
        kind: 'script-left',
        file: 'package.json',
        name: 'lint',
        before: 'effect-language-service check || true',
        reason: 'unclear shape, check by hand',
      },
    ];
    const parts: ReportParts = {
      tool: { version: '0.1.0', mappingsHash: 'abc' },
      startedAt: '2026-12-01T10:00:00.000Z',
      finishedAt: '2026-12-01T10:00:05.000Z',
      mode: 'default',
      configHash: 'cfg',
      project: { root: '/p', tsconfig: 'tsconfig.json', gitBefore: 'aaa' },
      files: [],
      sites: [],
      mapping: {},
      dependencies: { added: [], removed: [], tooling },
      generated: { airlocks: [], helpers: [] },
      repairRounds: 0,
      check: {
        findings: [],
        warnings: [],
        clean: true,
        progress: { files: 0, filesWithEffect: 0 },
        exitCode: 0,
      },
    };
    const report = buildReport(parts);
    expect(report.dependencies.tooling).toHaveLength(4);
    const markdown = renderMarkdown(report);
    for (const name of ['prepare', 'setup', LS, 'lint']) expect(markdown).toContain(name);
    expect(markdown).toContain('## Dependencies');
    expect(markdown).toMatch(/Tooling/);
  });
});
