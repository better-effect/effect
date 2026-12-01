/*
Feature: upgrade tooling cleanup keeps tsconfig and scripts intact in the edge cases (T-1593)
  As a developer whose tsconfig.json has trailing commas and comments
  I want upgrade to remove the language service plugin without touching anything else
  So that the file still parses and every neighbouring comment survives

  Scenario: a lone plugins entry with a trailing comma is removed with the whole property and the file still parses
    Given a tsconfig.json whose plugins array holds only the language service, with trailing commas
    When the plan is applied
    Then the plugins key is gone, the file is exactly the input without the plugins lines and still parses without errors

  Scenario: the last plugins entry with a trailing comma leaves the neighbour with its comma
    Given plugins [other, language service,] on separate lines
    When the plan is applied
    Then only the language service line is gone and the rest is byte-identical

  Scenario: the last plugins entry without a trailing comma takes the comma of its neighbour
    Given plugins [other, language service] on separate lines, and the same on one line
    When the plan is applied
    Then the neighbour stays without a comma and the rest is byte-identical

  Scenario: comments of neighbouring entries stay byte-identical
    Given the language service entry is last and the entry before it has a comment after its comma
    And the language service entry is first and the entry after it has a comment line above and a comment after it
    When the plan is applied
    Then every comment that belongs to another entry is still in the text at the same place

  Scenario: quotes make a script too risky to edit
    Given the script prepare is: echo "x&&y" && effect-language-service patch
    And the script setup is: echo 'a' && effect-language-service patch
    When the plan is applied
    Then both scripts are unchanged and each has a note that asks for a manual look

  Scenario: package.json counts as changed only when a script was edited or removed
    Given a dependency outcome with only a left script
    Then upgrade does not hand package.json to the formatter
    Given a dependency outcome with a removed script
    Then upgrade hands package.json to the formatter
    Given a dependency outcome with only a removed tsconfig plugin
    Then upgrade hands tsconfig.json but not package.json to the formatter

  Scenario: report.json on disk lists the tooling changes
    Given an upgrade whose dependency outcome has a removed script, a changed script, a removed plugin and a left script
    When upgrade finishes
    Then be-migration/report.json holds the four entries under dependencies.tooling with kind, file, name and before

Unit tests are generated from this BDD description.
*/
import { parseConfigFileTextToJson } from 'typescript';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies } from '../src/deps.ts';
import type { DependencyOutcome } from '../src/deps.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult, ToolingChange } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const LS = '@effect/language-service';
const LS_ENTRY = `{ "name": "${LS}" }`;
const OTHER_ENTRY = '{ "name": "other" }';

function manifestWith(scripts: Readonly<Record<string, string>>): string {
  const body = { name: 'fw', version: '1.0.0', scripts, devDependencies: { [LS]: '^0.79.0' } };
  return `${JSON.stringify(body, null, 2)}\n`;
}

/** A tsconfig whose plugins lines are `lines` (each already indented); `tail` follows the array. */
function tsconfigWith(lines: readonly string[], tail = ''): string {
  const plugins = ['    "plugins": [', ...lines, `    ]${tail}`];
  return ['{', '  "compilerOptions": {', ...plugins, '  }', '}', ''].join('\n');
}

const DEFAULT_RUN: ExecResult = { code: 0, stdout: '', stderr: '' };

async function applyTo(files: Readonly<Record<string, string>>) {
  const dir = await makeProject(files);
  const project = await projectInfo(dir);
  const plan = planDependencies(project, [], { kind: 'registry' }, { install: false });
  const ports: Ports = { ...realPorts, exec: { run: () => Promise.resolve(DEFAULT_RUN) } };
  const outcome: DependencyOutcome = await applyDependencies(project, plan, ports);
  return { dir, outcome };
}

async function tsconfigAfter(text: string): Promise<string> {
  const { dir } = await applyTo({ 'package.json': manifestWith({}), 'tsconfig.json': text });
  return readFileText(dir, 'tsconfig.json');
}

const parses = (text: string): boolean =>
  parseConfigFileTextToJson('tsconfig.json', text).error === undefined;

describe('[tooling-edge] tsconfig plugin removal', () => {
  it('[tooling-edge] a lone entry with trailing commas goes with its property and the file parses', async () => {
    const input = [
      '{',
      '  "compilerOptions": {',
      '    "plugins": [',
      `      ${LS_ENTRY},`,
      '    ],',
      '  },',
      '}',
      '',
    ].join('\n');
    const text = await tsconfigAfter(input);
    expect(text).toBe('{\n  "compilerOptions": {\n  },\n}\n');
    expect(parses(text)).toBe(true);
  });

  it('[tooling-edge] the last entry with a trailing comma leaves the neighbour with its comma', async () => {
    const text = await tsconfigAfter(tsconfigWith([`      ${OTHER_ENTRY},`, `      ${LS_ENTRY},`]));
    expect(text).toBe(tsconfigWith([`      ${OTHER_ENTRY},`]));
    expect(parses(text)).toBe(true);
  });

  it('[tooling-edge] the last entry without a trailing comma takes the comma of its neighbour', async () => {
    const text = await tsconfigAfter(tsconfigWith([`      ${OTHER_ENTRY},`, `      ${LS_ENTRY}`]));
    expect(text).toBe(tsconfigWith([`      ${OTHER_ENTRY}`]));
  });

  it('[tooling-edge] the same on one line', async () => {
    const line = (items: string): string =>
      `{\n  "compilerOptions": { "plugins": [${items}], "strict": true }\n}\n`;
    const text = await tsconfigAfter(line(`${OTHER_ENTRY}, ${LS_ENTRY}`));
    expect(text).toBe(line(OTHER_ENTRY));
  });

  it('[tooling-edge] a comment after the neighbour entry stays when the last entry goes', async () => {
    const input = tsconfigWith([`      ${OTHER_ENTRY}, // keep me`, `      ${LS_ENTRY} // ls`]);
    const text = await tsconfigAfter(input);
    expect(text).toBe(tsconfigWith([`      ${OTHER_ENTRY} // keep me`]));
  });

  it('[tooling-edge] comments of the next entry stay when the first entry goes', async () => {
    const input = tsconfigWith([
      `      ${LS_ENTRY}, // ls`,
      '      // leading comment of other',
      `      ${OTHER_ENTRY} // trailing comment of other`,
    ]);
    const text = await tsconfigAfter(input);
    expect(text).toBe(
      tsconfigWith([
        '      // leading comment of other',
        `      ${OTHER_ENTRY} // trailing comment of other`,
      ]),
    );
  });

  it('[tooling-edge] a block comment in front of the next entry stays on one line', async () => {
    const text = await tsconfigAfter(
      tsconfigWith([`      ${LS_ENTRY}, /* keep */ ${OTHER_ENTRY}`]),
    );
    expect(text).toBe(tsconfigWith([`      /* keep */ ${OTHER_ENTRY}`]));
  });
});

describe('[tooling-edge] quoted scripts', () => {
  it('[tooling-edge] a script with quotes and the binary is left and reported', async () => {
    const scripts = {
      prepare: 'echo "x&&y" && effect-language-service patch',
      setup: "echo 'a' && effect-language-service patch",
    };
    const { dir, outcome } = await applyTo({ 'package.json': manifestWith(scripts) });
    const written = JSON.parse(await readFileText(dir, 'package.json')) as {
      scripts?: Record<string, string>;
    };
    expect(written.scripts).toEqual(scripts);
    for (const name of ['prepare', 'setup']) {
      expect(outcome.tooling).toContainEqual(
        expect.objectContaining({ kind: 'script-left', name }),
      );
    }
  });
});

const CWD = '/work/app';
const CLEAN: CheckResult = {
  findings: [],
  warnings: [],
  clean: true,
  progress: { files: 1, filesWithEffect: 0 },
  exitCode: 0,
};

const BASE: UpgradeOptions = {
  cwd: CWD,
  install: false,
  bench: false,
  gate: false,
  reportDir: 'be-migration',
  timeout: 'wait-for-cleanup',
  importStyle: 'packages',
  allowNodeMismatch: false,
  nodeVersion: 'v24.0.0',
};

function change(kind: ToolingChange['kind'], file: string, name: string): ToolingChange {
  return { kind, file, name, before: `before ${name}`, reason: 'test' };
}

function stagesWith(tooling: readonly ToolingChange[]): Partial<UpgradeStages> {
  return {
    compose: () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    codemod: () =>
      Promise.resolve({
        passes: 1,
        changedFiles: [],
        residual: [],
        maxPassesReached: false,
        errors: [],
      }),
    generate: () => Promise.resolve([]),
    repair: () =>
      Promise.resolve({
        rounds: 1,
        changedFiles: [],
        remaining: [],
        unknownFailureSites: [],
        exitCode: 0,
      }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: () =>
      Promise.resolve({
        changes: [],
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
        tooling,
      }),
    check: () => Promise.resolve(CLEAN),
  };
}

/** Files the formatter was asked to format in its first run, project-relative. */
async function formattedFirst(tooling: readonly ToolingChange[]): Promise<readonly string[]> {
  const files: Record<string, string> = {
    [`${CWD}/package.json`]: JSON.stringify({ name: 'app' }),
    [`${CWD}/pnpm-lock.yaml`]: 'lockfileVersion: 9\n',
    [`${CWD}/tsconfig.json`]: '{}',
    [`${CWD}/node_modules/.bin/oxfmt`]: '',
  };
  const world = fakeWorld({ files });
  await upgrade({ ...BASE, stages: stagesWith(tooling) }, world.ports);
  const first = world.execCalls.find((call) => call.command === `${CWD}/node_modules/.bin/oxfmt`);
  return (first?.args ?? [])
    .filter((path) => !path.includes('/be-migration/'))
    .map((path) => path.slice(CWD.length + 1));
}

describe('[tooling-edge] package.json changed flag', () => {
  it('[tooling-edge] a left script does not mark package.json', async () => {
    expect(await formattedFirst([change('script-left', 'package.json', 'lint')])).toEqual([]);
  });

  it('[tooling-edge] a removed script marks package.json', async () => {
    expect(await formattedFirst([change('script-removed', 'package.json', 'prepare')])).toEqual([
      'package.json',
    ]);
  });

  it('[tooling-edge] a removed tsconfig plugin marks tsconfig.json only', async () => {
    expect(await formattedFirst([change('tsconfig-plugin-removed', 'tsconfig.json', LS)])).toEqual([
      'tsconfig.json',
    ]);
  });
});

describe('[tooling-edge] report on disk', () => {
  it('[tooling-edge] report.json lists the four tooling changes', async () => {
    const tooling: readonly ToolingChange[] = [
      change('script-removed', 'package.json', 'prepare'),
      { ...change('script-changed', 'package.json', 'setup'), after: 'husky' },
      change('tsconfig-plugin-removed', 'tsconfig.json', LS),
      change('script-left', 'package.json', 'lint'),
    ];
    const dir = await makeProject({
      'package.json': JSON.stringify({ name: 'app' }),
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    });
    const ports: Ports = {
      ...realPorts,
      git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
    };
    const code = await upgrade({ ...BASE, cwd: dir, stages: stagesWith(tooling) }, ports);
    expect(code).toBe(0);
    const report = JSON.parse(await readFileText(dir, 'be-migration/report.json')) as {
      dependencies: { tooling: readonly ToolingChange[] };
    };
    expect(report.dependencies.tooling).toEqual(tooling);
  });
});
