import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { execPath } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { docSampleSettingsOf } from '../src/settings.ts';
import { SETTINGS, SETTINGS_FILE, WORKSPACE, pageRootWith } from './support/doc-sample-fixture.ts';

const SPAWN_TIMEOUT_MS = 120_000;
const FILE = 'settings.json';

const COMMANDS = [
  {
    script: path.resolve(import.meta.dirname, '../src/docs-samples.ts'),
    usage: 'usage: docs-samples --config <file> [<root>] [--base <ref>]',
  },
  {
    script: path.resolve(import.meta.dirname, '../src/doc-sample-run.ts'),
    usage: 'usage: doc-sample-run --config <file> [--pages <dir>]',
  },
] as const;

const CHECK = { pages: ['one/*.md', 'two/*.md'], sources: ['three/*.ts', 'four/*.ts'] };
const RUN = {
  pages: ['five/*.md', 'six/*.md'],
  packagesFolder: 'libs',
  baseConfig: 'base.json',
  dependencies: ['seven', 'eight'],
  dependencyHost: 'libs/host',
};
const VALID = { check: CHECK, run: RUN };

const folderWith = (text: string): string => pageRootWith({ [FILE]: [text] });

const read = (text: string) => docSampleSettingsOf(FILE, folderWith(text));

function commandResults(args: readonly string[], cwd: string) {
  return COMMANDS.map(({ script }) => {
    const { status, stdout, stderr } = spawnSync(execPath, [script, ...args], {
      cwd,
      encoding: 'utf8',
    });
    return { status, stdout, stderr };
  });
}

const USAGE_RESULTS = COMMANDS.map(({ usage }) => ({
  status: 2,
  stdout: '',
  stderr: `${usage}\n`,
}));

const listForms = (list: readonly string[]): Readonly<Record<string, unknown>> => ({
  missing: undefined,
  text: list[0],
  number: 1,
  null: null,
  empty: [],
  'empty entry': [...list, ''],
  'number entry': [...list, 1],
});

const textForms: Readonly<Record<string, unknown>> = {
  missing: undefined,
  number: 1,
  null: null,
  empty: '',
  list: ['libs'],
};

const fieldForms = (
  name: string,
  forms: Readonly<Record<string, unknown>>,
  withValue: (value: unknown) => unknown,
): readonly (readonly [string, unknown])[] =>
  Object.entries(forms).map(([form, value]) => [`${name}: ${form}`, withValue(value)]);

const WRONG_SHAPES: readonly (readonly [string, unknown])[] = [
  ['root: null', null],
  ['root: list', [VALID]],
  ['root: text', 'settings'],
  ['root: number', 1],
  ['check: missing', { run: RUN }],
  ['check: null', { check: null, run: RUN }],
  ['run: missing', { check: CHECK }],
  ['run: text', { check: CHECK, run: 'run' }],
  ...fieldForms('check.pages', listForms(CHECK.pages), (pages) => ({
    check: { ...CHECK, pages },
    run: RUN,
  })),
  ...fieldForms('check.sources', listForms(CHECK.sources), (sources) => ({
    check: { ...CHECK, sources },
    run: RUN,
  })),
  ...fieldForms('run.pages', listForms(RUN.pages), (pages) => ({
    check: CHECK,
    run: { ...RUN, pages },
  })),
  ...fieldForms('run.packagesFolder', textForms, (packagesFolder) => ({
    check: CHECK,
    run: { ...RUN, packagesFolder },
  })),
  ...fieldForms('run.baseConfig', textForms, (baseConfig) => ({
    check: CHECK,
    run: { ...RUN, baseConfig },
  })),
  ...fieldForms('run.dependencies', listForms(RUN.dependencies), (dependencies) => ({
    check: CHECK,
    run: { ...RUN, dependencies },
  })),
  ...fieldForms('run.dependencyHost', textForms, (dependencyHost) => ({
    check: CHECK,
    run: { ...RUN, dependencyHost },
  })),
];

describe('doc sample settings: the settings file', () => {
  it('[DX-4076-1] the settings file of this repository gives its globs and folders, and a relative path is read from the given folder (valid)', () => {
    expect(docSampleSettingsOf(SETTINGS_FILE, folderWith(''))).toStrictEqual(SETTINGS);
    expect(read(JSON.stringify(VALID))).toStrictEqual(VALID);
    expect(docSampleSettingsOf(path.relative(WORKSPACE, SETTINGS_FILE), WORKSPACE)).toStrictEqual(
      SETTINGS,
    );
  });

  it(
    '[DX-4076-2] [regression] no --config, a form without a value, a second --config, a missing file and bad JSON print the usage and exit 2 in both commands (invalid)',
    () => {
      const folder = pageRootWith({
        [FILE]: [JSON.stringify(VALID)],
        'broken.json': ['{ "check": '],
      });
      const forms: Readonly<Record<string, readonly string[]>> = {
        'no --config': [],
        'no value': ['--config'],
        'equals sign': [`--config=${FILE}`],
        'option as the value': ['--config', '--pages'],
        'second --config': ['--config', FILE, '--config', FILE],
        'missing file': ['--config', 'absent.json'],
        'not JSON': ['--config', 'broken.json'],
      };

      expect(docSampleSettingsOf(undefined, folder)).toBeUndefined();
      expect(docSampleSettingsOf('absent.json', folder)).toBeUndefined();
      expect(docSampleSettingsOf('broken.json', folder)).toBeUndefined();
      expect(
        Object.fromEntries(
          Object.entries(forms).map(([form, args]) => [form, commandResults(args, folder)]),
        ),
      ).toStrictEqual(Object.fromEntries(Object.keys(forms).map((form) => [form, USAGE_RESULTS])));
    },
    SPAWN_TIMEOUT_MS,
  );

  it(
    '[DX-4076-3] a wrong shape, an empty list and an empty string are refused and print the usage, and an extra field is ignored (invalid, valid)',
    () => {
      expect(
        Object.fromEntries(
          WRONG_SHAPES.map(([form, value]) => [form, read(JSON.stringify(value))]),
        ),
      ).toStrictEqual(Object.fromEntries(WRONG_SHAPES.map(([form]) => [form, undefined])));
      expect(
        read(
          JSON.stringify({
            extra: 1,
            check: { ...CHECK, extra: 2 },
            run: { ...RUN, extra: 3 },
          }),
        ),
      ).toStrictEqual(VALID);
      const folder = folderWith(JSON.stringify({ check: { ...CHECK, pages: [] }, run: RUN }));
      expect(commandResults(['--config', FILE], folder)).toStrictEqual(USAGE_RESULTS);
    },
    SPAWN_TIMEOUT_MS,
  );
});
