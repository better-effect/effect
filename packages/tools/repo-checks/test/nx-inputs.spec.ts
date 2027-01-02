import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { expandInputs, redundantInputs, watches } from './support/nx-input-coverage.ts';
import { isRecord } from '@better-effect/kernel/guards';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const ROOT = '{workspaceRoot}';
const WORKFLOW_DIRECTORY = '.github/workflows';
const ACTION_FILE = '.github/actions/setup/action.yml';
const ROOT_FILES: readonly string[] = [
  '.gitattributes',
  '.jscpd.json',
  '.oxfmtrc.json',
  '.tool-versions',
];
const GROUP_PREFIX = 'test-';
const NO_PACKAGES_GROUPS: readonly string[] = ['test-pr-process'];
const EVERY_GROUP: readonly string[] = [
  '{projectRoot}/**/*',
  '{workspaceRoot}/nx.json',
  '{workspaceRoot}/pnpm-lock.yaml',
  '{workspaceRoot}/.husky/*',
  '{workspaceRoot}/docs/**/*',
];
const PACKAGES = '{workspaceRoot}/packages/**/*';
const COLOR_INPUTS: readonly unknown[] = [{ env: 'FORCE_COLOR' }, { env: 'NO_COLOR' }];
const REQUIRED_BY_DEFAULT: readonly string[] = [
  'default',
  '{workspaceRoot}/packages/**/*',
  '{workspaceRoot}/docs/**/*',
  '{workspaceRoot}/pnpm-lock.yaml',
];

type JSONValue = Readonly<Record<string, unknown>>;

function readJSON(relative: string): JSONValue {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, relative), 'utf8'));
  if (!isRecord(parsed)) assert.fail(`${relative} is not a JSON object`);
  return parsed;
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function inputsOf(target: unknown): readonly unknown[] | undefined {
  const inputs = field(target, 'inputs');
  return Array.isArray(inputs) ? inputs.map((entry: unknown) => entry) : undefined;
}

function recordOf(value: unknown): JSONValue {
  return isRecord(value) ? value : {};
}

const project = readJSON('tools/project.json');
const targets = recordOf(field(project, 'targets'));
const workspaceNamed = recordOf(field(readJSON('nx.json'), 'namedInputs'));
const named: JSONValue = { ...workspaceNamed, ...recordOf(field(project, 'namedInputs')) };
const toolsTest = field(targets, 'test');
const defaultTest = field(field(readJSON('nx.json'), 'targetDefaults'), 'test');
const groupNames = Object.keys(targets)
  .filter((name) => name.startsWith(GROUP_PREFIX))
  .toSorted();

function colorMissing(inputs: readonly unknown[] | undefined): readonly unknown[] {
  return COLOR_INPUTS.filter(
    (wanted) =>
      !(inputs ?? []).some((entry) => isRecord(entry) && entry['env'] === field(wanted, 'env')),
  );
}

function effective(name: string): readonly unknown[] {
  return expandInputs(inputsOf(targets[name]) ?? [], named);
}

function missing(inputs: readonly unknown[], required: readonly string[]): readonly string[] {
  return required.filter((entry) => !inputs.includes(entry));
}

function unknownNames(inputs: readonly unknown[]): readonly string[] {
  return inputs.filter(
    (entry): entry is string =>
      typeof entry === 'string' && !entry.startsWith('{') && !entry.startsWith('!'),
  );
}

describe('[nx-inputs] tools test group cache inputs', () => {
  it('[nx-inputs] there are several test groups and each one has an inputs list', () => {
    expect(groupNames.length).toBeGreaterThan(1);
    expect(groupNames.filter((name) => inputsOf(targets[name]) === undefined)).toStrictEqual([]);
  });

  it('[nx-inputs] every test group watches the project, nx.json, the lock file, the hooks and docs', () => {
    const lacking = groupNames.flatMap((name) =>
      missing(effective(name), EVERY_GROUP).map((entry) => `${name}: ${entry}`),
    );
    expect(lacking).toStrictEqual([]);
  });

  it('[nx-inputs] every test group except the process group watches the packages', () => {
    const lacking = groupNames
      .filter((name) => !NO_PACKAGES_GROUPS.includes(name))
      .filter((name) => !effective(name).includes(PACKAGES));
    expect(lacking).toStrictEqual([]);
  });

  it('[NXI-3423-1] [regression] the process group watches the pick sources at both depths', () => {
    const inputs = effective('test-pr-process');
    const sources = [
      'ze-factory/support/pick/src/choose.ts',
      'ze-factory/support/pick/src/airlocks/gh.ts',
    ];
    expect(sources.filter((file) => !watches(inputs, file))).toStrictEqual([]);
  });

  it('[nx-inputs] every name a group input uses is a named input that exists', () => {
    const raw = groupNames.flatMap((name) => unknownNames(inputsOf(targets[name]) ?? []));
    expect(raw.filter((entry) => !Object.hasOwn(named, entry))).toStrictEqual([]);
    expect(groupNames.flatMap((name) => unknownNames(effective(name)))).toStrictEqual([]);
  });

  it('[nx-inputs] the nx.json targetDefaults.test inputs alone miss those paths', () => {
    expect(missing(inputsOf(defaultTest) ?? [], REQUIRED_BY_DEFAULT)).toStrictEqual([
      '{workspaceRoot}/packages/**/*',
      '{workspaceRoot}/docs/**/*',
      '{workspaceRoot}/pnpm-lock.yaml',
    ]);
  });

  it('[nx-inputs] tools:test stays cacheable and only runs the test groups', () => {
    expect(field(toolsTest, 'cache')).not.toBe(false);
    expect(field(toolsTest, 'executor')).toBe('nx:noop');
    const depends = field(toolsTest, 'dependsOn');
    const listed = Array.isArray(depends) ? depends.map((entry: unknown) => entry) : [];
    expect(listed.map(String).toSorted()).toStrictEqual(groupNames);
  });

  it('[nx-inputs] every group inputs list is well formed', () => {
    expect(groupNames).not.toHaveLength(0);
    for (const name of groupNames) {
      const inputs = inputsOf(targets[name]) ?? [];
      expect(field(targets[name], 'cache')).not.toBe(false);
      expect(inputs.every((entry) => typeof entry === 'string' || isRecord(entry))).toBe(true);
    }
  });

  it('[nx-inputs] [regression] the nx.json test default and the cli and lint test targets track both color variables', () => {
    const lists = {
      'nx.json': inputsOf(defaultTest),
      cli: inputsOf(
        field(recordOf(field(readJSON('packages/cli/project.json'), 'targets')), 'test'),
      ),
      lint: inputsOf(
        field(recordOf(field(readJSON('packages/lint/project.json'), 'targets')), 'test'),
      ),
    };
    for (const [owner, inputs] of Object.entries(lists)) {
      expect(inputs, owner).toBeDefined();
      expect(colorMissing(inputs), owner).toStrictEqual([]);
    }
  });

  it('[nx-inputs] every test group tracks both color variables after the named inputs expand', () => {
    const lacking = groupNames.flatMap((name) =>
      colorMissing(effective(name)).map((entry) => `${name}: ${JSON.stringify(entry)}`),
    );
    expect(lacking).toStrictEqual([]);
  });

  it('[nx-inputs] [regression] a list with one color variable is missing the other one', () => {
    expect(colorMissing([{ env: 'NO_COLOR' }])).toStrictEqual([{ env: 'FORCE_COLOR' }]);
    expect(colorMissing([{ env: 'CI' }, 'default'])).toStrictEqual(COLOR_INPUTS);
    expect(colorMissing(undefined)).toStrictEqual(COLOR_INPUTS);
    expect(colorMissing(COLOR_INPUTS)).toStrictEqual([]);
  });

  it('[nx-inputs] [regression] every group watches every workflow file', () => {
    const files = readdirSync(path.join(REPO_ROOT, WORKFLOW_DIRECTORY));
    expect(files.length).toBeGreaterThan(0);
    const unwatched = groupNames.flatMap((name) =>
      files
        .filter((file) => !watches(effective(name), `${WORKFLOW_DIRECTORY}/${file}`))
        .map((file) => `${name}: ${file}`),
    );
    expect(unwatched).toStrictEqual([]);
  });

  it('[nx-inputs] [regression] every group watches the setup action of the CI workflow', () => {
    const unwatched = groupNames.filter((name) => !watches(effective(name), ACTION_FILE));
    expect(unwatched).toStrictEqual([]);
  });

  it('[nx-inputs] [regression] every group watches the root config files that specs read', () => {
    expect(ROOT_FILES.filter((file) => !existsSync(path.join(REPO_ROOT, file)))).toStrictEqual([]);
    const unwatched = ROOT_FILES.filter(
      (file) => !groupNames.every((name) => watches(effective(name), file)),
    );
    expect(unwatched).toStrictEqual([]);
  });

  it('[nx-inputs] no group input is covered by another one', () => {
    const redundant = groupNames.flatMap((name) =>
      redundantInputs(effective(name)).map((entry) => `${name}: ${entry}`),
    );
    expect(redundant).toStrictEqual([]);
  });

  it('[nx-inputs] [regression] a workflow file outside every input is not watched', () => {
    const inputs = ['default', `${ROOT}/packages/**/*`, `${ROOT}/.github/workflows/ci.yml`];
    expect(watches(inputs, '.github/workflows/ci.yml')).toBe(true);
    expect(watches(inputs, '.github/workflows/merge-queue.yml')).toBe(false);
    expect(watches(['default', { fileset: 'x' }], '.github/workflows/ci.yml')).toBe(false);
  });

  it('[nx-inputs] [regression] a literal inside a glob and a repeated entry are redundant', () => {
    const glob = `${ROOT}/.github/workflows/**/*`;
    const literal = `${ROOT}/.github/workflows/ci.yml`;
    expect(redundantInputs([glob, literal])).toStrictEqual([literal]);
    expect(redundantInputs([literal, literal])).toStrictEqual([literal, literal]);
  });

  it('[nx-inputs] [regression] named inputs, objects and unrelated paths are not redundant', () => {
    const inputs = ['default', '^production', { env: 'CI' }, `${ROOT}/packages/**/*`];
    expect(redundantInputs([...inputs, `${ROOT}/docs/**/*`, `${ROOT}/nx.json`])).toStrictEqual([]);
  });

  it('[nx-inputs] [regression] one star stays in its folder and a dot is a plain dot', () => {
    const inputs = [`${ROOT}/.husky/*`, `${ROOT}/**/tsconfig*.json`];
    expect(watches(inputs, '.husky/pre-push')).toBe(true);
    expect(watches(inputs, '.husky/helpers/run')).toBe(false);
    expect(watches(inputs, 'tsconfig.base.json')).toBe(true);
    expect(watches(inputs, 'packages/core/tsconfig.json')).toBe(true);
    expect(watches(inputs, 'packages/core/tsconfigXjson')).toBe(false);
  });

  it('[nx-inputs] a named input expands to its entries, also through another named input', () => {
    const names = { a: ['x', 'b'], b: ['y', { env: 'CI' }] };
    expect(expandInputs(['a', 'z'], names)).toStrictEqual(['x', 'y', { env: 'CI' }, 'z']);
  });

  it('[nx-inputs] an unknown name, an object and a name that is no list stay as they are or vanish', () => {
    expect(expandInputs(['nope', { env: 'CI' }], {})).toStrictEqual(['nope', { env: 'CI' }]);
    expect(expandInputs(['broken'], { broken: 'text' })).toStrictEqual([]);
    expect(expandInputs([], { a: ['x'] })).toStrictEqual([]);
  });

  it('[nx-inputs] [regression] a named input that refers to itself does not loop', () => {
    expect(expandInputs(['a'], { a: ['x', 'a'] })).toStrictEqual(['x']);
    expect(expandInputs(['a'], { a: ['b'], b: ['a', 'y'] })).toStrictEqual(['y']);
  });
});
