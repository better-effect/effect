import { parseConfigFileTextToJson } from 'typescript';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyDependencies, planDependencies } from '../src/deps.ts';
import type { DependencyOutcome } from '../src/deps-types.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult, ToolingChange } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { hasFields, isListOf, isManifest, isRecord, readJson } from './support/json-read.ts';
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
const LS_ENTRY = `{ "name": "${LS}" }`;
const OTHER_ENTRY = '{ "name": "other" }';

function manifestWith(scripts: Readonly<Record<string, string>>): string {
  const body = { name: 'fw', version: '1.0.0', scripts, devDependencies: { [LS]: '^0.79.0' } };
  return `${JSON.stringify(body, null, 2)}\n`;
}

function tsconfigWith(lines: readonly string[], tail = ''): string {
  const plugins = ['    "plugins": [', ...lines, `    ]${tail}`];
  return ['{', '  "compilerOptions": {', ...plugins, '  }', '}', ''].join('\n');
}

const DEFAULT_RUN: ExecResult = { code: 0, stdout: '', stderr: '' };

async function applyTo(files: Readonly<Record<string, string>>) {
  const dir = await makeProject(files);
  const project = await projectInfo(dir);
  const plan = planDependencies(project, [], { kind: 'registry' }, { install: false });
  const ports: Ports = { ...realPorts, exec: { run: async () => Promise.resolve(DEFAULT_RUN) } };
  const outcome: DependencyOutcome = await valueOfOp(applyDependencies(project, plan, ports));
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
    const written = readJson(await readFileText(dir, 'package.json'), isManifest, 'package.json');
    expect(written.scripts).toStrictEqual(scripts);
    for (const name of ['prepare', 'setup']) {
      expect(outcome.tooling).toContainEqual(containing({ kind: 'script-left', name }));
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
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    codemod: async () =>
      Promise.resolve({
        passes: 1,
        changedFiles: [],
        residual: [],
        maxPassesReached: false,
        errors: [],
      }),
    generate: async () => Promise.resolve([]),
    repair: async () =>
      Promise.resolve({
        rounds: 1,
        changedFiles: [],
        remaining: [],
        unknownFailureSites: [],
        exitCode: 0,
      }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: async () =>
      Promise.resolve({
        changes: [],
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
        tooling,
      }),
    check: async () => Promise.resolve(CLEAN),
  };
}

async function formattedFirst(tooling: readonly ToolingChange[]): Promise<readonly string[]> {
  const files: Record<string, string> = {
    [`${CWD}/package.json`]: JSON.stringify({ name: 'app' }),
    [`${CWD}/pnpm-lock.yaml`]: 'lockfileVersion: 9\n',
    [`${CWD}/tsconfig.json`]: '{}',
    [`${CWD}/node_modules/.bin/oxfmt`]: '',
    [`${CWD}/src/policies.ts`]: 'export const network = {} as const;\n',
  };
  const world = fakeWorld({ files });
  await valueOfOp(upgrade({ ...BASE, stages: stagesWith(tooling) }, world.ports));
  const first = world.execCalls.find((call) => call.command === `${CWD}/node_modules/.bin/oxfmt`);
  return (first?.args ?? [])
    .filter((path) => !path.includes('/be-migration/'))
    .map((path) => path.slice(CWD.length + 1));
}

describe('[tooling-edge] package.json changed flag', () => {
  it('[tooling-edge] a left script does not mark package.json', async () => {
    expect(await formattedFirst([change('script-left', 'package.json', 'lint')])).toStrictEqual([]);
  });

  it('[tooling-edge] a removed script marks package.json', async () => {
    expect(
      await formattedFirst([change('script-removed', 'package.json', 'prepare')]),
    ).toStrictEqual(['package.json']);
  });

  it('[tooling-edge] a removed tsconfig plugin marks tsconfig.json only', async () => {
    expect(
      await formattedFirst([change('tsconfig-plugin-removed', 'tsconfig.json', LS)]),
    ).toStrictEqual(['tsconfig.json']);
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
      git: {
        isClean: async () => Promise.resolve(true),
        headSha: async () => Promise.resolve('abc1234'),
      },
    };
    const code = await valueOfOp(
      upgrade({ ...BASE, cwd: dir, stages: stagesWith(tooling) }, ports),
    );
    expect(code).toBe(0);
    const report = readJson(
      await readFileText(dir, 'be-migration/report.json'),
      hasFields({ dependencies: hasFields({ tooling: isListOf(isRecord) }) }),
      'report.json',
    );
    expect(report.dependencies.tooling).toStrictEqual(tooling);
  });
});
