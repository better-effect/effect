import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { checkScript, readRepoFile } from '../support/ci-workflow-test-support.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const TARGET = 'repeated-airlock';
const CONFIG = 'tools/config/lint/repeated-airlock.oxlintrc.json';
const RULE_ID = '@better-effect/no-repeated-airlock';
const COMMAND = `oxlint --config ${CONFIG} packages tools/scripts ze-factory`;
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const CASE_TIMEOUT_MS = 120_000;
const KEY = "fs.readFileSync(·, 'utf8')";

const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
  isRecord(value) ? value : {};

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const parsedFile = (relative: string): Readonly<Record<string, unknown>> =>
  recordOf(JSON.parse(readRepoFile(relative)));

const targetOf = (): Readonly<Record<string, unknown>> =>
  recordOf(recordOf(parsedFile('tools/project.json')['targets'])[TARGET]);

const commandOf = (): string => {
  const { command } = recordOf(targetOf()['options']);
  return typeof command === 'string' ? command : '';
};

const wrapperOf = (name: string): string =>
  [
    "import { airlockSync } from '@better-effect/kernel';",
    "import { readFileSync } from 'node:fs';",
    `export function ${name}(file) { return airlockSync(() => readFileSync(file, 'utf8'), String); }`,
    '',
  ].join('\n');

const found = (fn: string, other: string): string =>
  `The function \`${fn}\` wraps \`${KEY}\`, and the border file \`${other}\` already has a wrapper for the same call. Fix: import the wrapper from \`${other}\` and delete \`${fn}\`; when this package cannot import that file, move the wrapper into a package that both can import`;

let workspace = '';

const write = (relative: string, text: string): void => {
  const file = path.join(workspace, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

const writePackages = (folder: string): void => {
  for (const { name, fn } of [
    { name: 'first', fn: 'readText' },
    { name: 'second', fn: 'readAgain' },
  ]) {
    write(`packages/${name}/tsconfig.json`, '{}\n');
    write(`packages/${name}/${folder}/read.ts`, wrapperOf(fn));
  }
  write('tools/scripts/index.ts', 'export const script = 1;\n');
  write('ze-factory/index.ts', 'export const factory = 1;\n');
};

const runGate = (): {
  readonly status: number | null;
  readonly files: unknown;
  readonly diagnostics: readonly Readonly<Record<string, unknown>>[];
} => {
  write(CONFIG, readRepoFile(CONFIG));
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(workspace, 'node_modules'), 'dir');
  const [, ...args] = commandOf().split(' ');
  const run = spawnSync(
    path.join(ROOT, 'node_modules/.bin/oxlint'),
    ['--format', 'json', ...args],
    {
      cwd: workspace,
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: SOURCE_CONDITION },
    },
  );
  const report = recordOf(JSON.parse(run.stdout));
  return {
    status: run.status,
    files: report['number_of_files'],
    diagnostics: listOf(report['diagnostics']).map(recordOf),
  };
};

describe('the gate tools:repeated-airlock', () => {
  beforeEach(() => {
    workspace = realpathSync(mkdtempSync(path.join(tmpdir(), 'repeated-airlock-gate-')));
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  it(
    '[NRA-16] the command of the gate reports a copy in another package as a warning, names the other file and exits with 0',
    () => {
      expect(commandOf()).toBe(COMMAND);
      writePackages('src/airlocks');

      const { status, diagnostics } = runGate();

      expect(status).toBe(0);
      expect(diagnostics).toHaveLength(1);
      const reported = String(diagnostics[0]?.['filename']);
      const inFirst = reported === 'packages/first/src/airlocks/read.ts';
      expect([reported, diagnostics[0]?.['severity'], diagnostics[0]?.['message']]).toStrictEqual([
        `packages/${inFirst ? 'first' : 'second'}/src/airlocks/read.ts`,
        'warning',
        found(
          inFirst ? 'readText' : 'readAgain',
          `packages/${inFirst ? 'second' : 'first'}/src/airlocks/read.ts`,
        ),
      ]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[NRA-17] the command of the gate reports nothing for the same call outside the border folders',
    () => {
      expect(existsSync(path.join(ROOT, CONFIG))).toBe(true);
      writePackages('src');

      expect(runGate()).toStrictEqual({ status: 0, files: 4, diagnostics: [] });
    },
    CASE_TIMEOUT_MS,
  );

  it('[NRA-18] the config of the gate turns on this rule only, with the same entry as .oxlintrc.json', () => {
    expect(existsSync(path.join(ROOT, CONFIG))).toBe(true);
    const gate = parsedFile(CONFIG);
    const entry = recordOf(parsedFile('.oxlintrc.json')['rules'])[RULE_ID];

    expect(listOf(entry)[0]).toBe('warn');
    expect(gate['rules']).toStrictEqual({ [RULE_ID]: entry });
    expect(gate['categories']).toStrictEqual({ correctness: 'off' });
    expect(gate['overrides']).toBeUndefined();
  });

  it('[NRA-19] the target has the exact command, and pnpm check, CI and the preflight run it', () => {
    expect(targetOf()).toStrictEqual({
      cache: false,
      executor: 'nx:run-commands',
      options: { command: COMMAND, env: { NODE_OPTIONS: SOURCE_CONDITION } },
    });
    const targetsIn = (text: string): readonly string[] =>
      / -t ([\w,:-]+)/.exec(text)?.[1]?.split(',') ?? [];
    const repositoryGroup = listOf(parsedFile('tools/config/preflight/preflight.json')['groups'])
      .map(recordOf)
      .find((group) => group['name'] === 'repository');
    const ciStep = /^\s*run: (pnpm nx run-many .* -p tools .*)$/m.exec(
      readRepoFile('.github/workflows/ci.yml'),
    )?.[1];

    expect(targetsIn(checkScript())).toContain(TARGET);
    expect(targetsIn(ciStep ?? '')).toContain(TARGET);
    expect(targetsIn(listOf(repositoryGroup?.['args']).join(' '))).toContain(TARGET);
  });
});
