/*
Feature: upgrade removes the scripts and tsconfig plugin of an Effect tooling package it removes (T-1590)
  As a developer whose project used the Effect language service
  I want upgrade to drop the scripts that call its binary and its tsconfig plugin entry along with the dependency
  So that the install step does not fail and no stale editor plugin stays behind

  Background:
    Given a package.json with the devDependency @effect/language-service
    And the plan removes that dependency

  Scenario: a script that is only the binary is removed
    Given the script prepare is "effect-language-service patch"
    When the plan is applied
    Then the scripts map has no prepare entry and the other scripts are untouched
    And the outcome lists the removed script prepare

  Scenario: a script that runs the binary through a package runner is removed
    Given the script setup is "pnpm exec effect-language-service patch"
    When the plan is applied
    Then the script setup is removed

  Scenario: the binary segment of an && chain is stripped
    Given the script prepare is "husky && effect-language-service patch"
    When the plan is applied
    Then the script prepare is "husky"
    And the outcome lists the changed script with its old and new command

  Scenario: a script that mixes the binary with other operators is left and reported
    Given the script prepare is "effect-language-service patch || true"
    When the plan is applied
    Then the script is unchanged
    And the outcome has a note for the script that asks for a manual look

  Scenario: an empty scripts map is dropped
    Given prepare is the only script
    When the plan is applied
    Then package.json has no scripts key

  Scenario: the tsconfig plugin entry is removed and comments stay
    Given a tsconfig.json with comments and plugins [{ "name": "@effect/language-service" }, { "name": "other" }]
    When the plan is applied
    Then the plugins array holds only other, the comments are still in the text and the rest of the file is byte-identical
    And the outcome lists the removed tsconfig plugin

  Scenario: a plugins array that only held the entry is removed whole
    Given a tsconfig.json whose plugins array only holds the language service
    When the plan is applied
    Then the file has no plugins key and still parses

  Scenario: nothing changes without the tooling package
    Given a package.json with no Effect tooling package
    When the plan is applied
    Then scripts and tsconfig stay byte-identical and the outcome has no tooling entries

  Scenario: the install step does not see the removed script
    Given the script prepare is "effect-language-service patch"
    When the plan is applied with install enabled
    Then package.json is written before the install command runs and has no prepare script

  Scenario: the report names every removal
    Given an outcome with a removed script, a changed script, a removed tsconfig plugin and a left script
    When the report is built
    Then report.json and report.md list each of the four

Unit tests are generated from this BDD description.
*/
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies } from '../src/deps.ts';
import type { DependencyOutcome } from '../src/deps.ts';
import type { Exec, Ports } from '../src/ports.ts';
import { buildReport, renderMarkdown } from '../src/report.ts';
import type { ReportParts } from '../src/report.ts';
import type { ToolingChange } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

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

const okExec: Exec = { run: () => Promise.resolve({ code: 0, stdout: '', stderr: '' }) };
const portsWith = (exec: Exec): Ports => ({ ...realPorts, exec });

async function upgradeDeps(
  files: Readonly<Record<string, string>>,
  exec: Exec = okExec,
): Promise<{ dir: string; outcome: DependencyOutcome }> {
  const dir = await makeProject(files);
  const project = await projectInfo(dir);
  const plan = planDependencies(project, [], { kind: 'registry' }, { install: false });
  const outcome = await applyDependencies(project, plan, portsWith(exec));
  return { dir, outcome };
}

async function scriptsOf(dir: string): Promise<Record<string, string> | undefined> {
  const text = await readFileText(dir, 'package.json');
  const parsed = JSON.parse(text) as { scripts?: Record<string, string> };
  return parsed.scripts;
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
    expect(await scriptsOf(dir)).toEqual({ test: 'vitest run' });
    expect(toolingOf(outcome)).toContainEqual(
      expect.objectContaining({ kind: 'script-removed', name: 'prepare', file: 'package.json' }),
    );
  });

  it('[tooling] a script that runs the binary through a package runner is removed', async () => {
    const { dir } = await upgradeDeps({
      'package.json': manifest({ setup: 'pnpm exec effect-language-service patch', a: 'b' }),
    });
    expect(await scriptsOf(dir)).toEqual({ a: 'b' });
  });

  it('[tooling] the binary segment of an && chain is stripped', async () => {
    const { dir, outcome } = await upgradeDeps({
      'package.json': manifest({ prepare: 'husky && effect-language-service patch' }),
    });
    expect(await scriptsOf(dir)).toEqual({ prepare: 'husky' });
    expect(toolingOf(outcome)).toContainEqual(
      expect.objectContaining({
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
    expect(await scriptsOf(dir)).toEqual({ prepare: 'effect-language-service patch || true' });
    expect(toolingOf(outcome)).toContainEqual(
      expect.objectContaining({ kind: 'script-left', name: 'prepare' }),
    );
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
      expect.objectContaining({ kind: 'tsconfig-plugin-removed', name: LS, file: 'tsconfig.json' }),
    );
  });

  it('[tooling] a plugins array that only held the entry is removed whole', async () => {
    const { dir } = await upgradeDeps({
      'package.json': manifest(undefined),
      'tsconfig.json': `{\n  "compilerOptions": {\n    "strict": true,\n    "plugins": [{ "name": "${LS}" }]\n  }\n}\n`,
    });
    const text = await readFileText(dir, 'tsconfig.json');
    expect(text).not.toContain('plugins');
    expect(JSON.parse(text)).toEqual({ compilerOptions: { strict: true } });
  });

  it('[tooling] nothing changes without the tooling package', async () => {
    const original = manifest({ prepare: 'effect-language-service patch' }, false);
    const { dir, outcome } = await upgradeDeps({
      'package.json': original,
      'tsconfig.json': TSCONFIG_OTHER,
    });
    expect(await readFileText(dir, 'package.json')).toBe(original);
    expect(await readFileText(dir, 'tsconfig.json')).toBe(TSCONFIG_OTHER);
    expect(toolingOf(outcome)).toEqual([]);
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
    await applyDependencies(project, plan, portsWith(exec));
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
