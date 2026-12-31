import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { formatFinding } from '@better-effect/tools-lint-api';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import {
  BROKEN_ROOTS,
  CHECK_TIMEOUT_MS,
  at,
} from '../../../../tools/scripts/test/support/lint-api-spec-helpers.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const PACKAGE = 'packages/tools/lint-api';
const MAIN = `${PACKAGE}/src/main.ts`;
const PACKAGES_ARGS: readonly string[] = Object.freeze(['--packages', 'packages']);
const USAGE = 'usage: lint-api --packages <folder of the packages> [<root>]';
const OLD_FOLDERS: readonly string[] = Object.freeze(['tools/scripts', 'tools/scripts/lint-api']);
const MOVED_FILES: readonly string[] = Object.freeze([
  'lint-api.ts',
  'lint-api-casing-names.ts',
  'lint-api-casing-spelling.ts',
  'lint-api-members.ts',
  'lint-api-model.ts',
  'lint-api-no-bare-unknown.ts',
  'lint-api-no-enum.ts',
  'lint-api-signals.ts',
  'lint-api-signals-sites.ts',
  'lint-api-symbols.ts',
  'lint-api-types.ts',
  'lint-api/boolean-is-prefix.ts',
  'lint-api/bytes-are-uint8array.ts',
  'lint-api/bytes-generic-forms.ts',
  'lint-api/bytes-walk.ts',
  'lint-api/callback-signal-last.ts',
  'lint-api/casing.ts',
  'lint-api/factory-naming.ts',
  'lint-api/mirrors-tag.ts',
  'lint-api/no-date-object.ts',
  'lint-api/no-duplicate-concept.ts',
  'lint-api/no-negative-option.ts',
  'lint-api/signal-in-options.ts',
  'lint-api/sync-twin-naming.ts',
]);
const PUBLIC_VALUES: readonly string[] = Object.freeze([
  'API_RULES',
  'DATE_OBJECT_MESSAGE',
  'NO_DATE_OBJECT_RULE',
  'NO_DUPLICATE_CONCEPT_RULE',
  'SOURCE_CONDITION',
  'UNKNOWN_ROLE_NAMES',
  'UNRESOLVED_TYPE_MESSAGE',
  'bareUnknownParameterMessage',
  'bareUnknownReturnMessage',
  'booleanIsPrefix',
  'booleanProperties',
  'bytesAreUint8Array',
  'callbackSignalLast',
  'casing',
  'checkCasing',
  'checkRepository',
  'createReusableSources',
  'entryExports',
  'factoryNaming',
  'formatFinding',
  'isShapeCandidate',
  'mirroredDeclarations',
  'mirrorsTag',
  'noBareUnknown',
  'noDateObject',
  'noDuplicateConcept',
  'noEnum',
  'noNegativeOption',
  'noNodeBuiltinsInRoot',
  'optionMembers',
  'outputRoots',
  'publicCallables',
  'publicEntries',
  'publicEntryExports',
  'publicExports',
  'publicMembers',
  'publicNames',
  'publicSignatureSites',
  'publicTypePositions',
  'readPublicApi',
  'signalInOptions',
  'syncTwinNaming',
]);
const RULE_IDS: readonly string[] = Object.freeze([
  'casing',
  'mirrors-tag',
  'signal-in-options',
  'callback-signal-last',
  'sync-twin-naming',
  'no-date-object',
  'factory-naming',
  'bytes-are-uint8array',
  'boolean-is-prefix',
  'no-negative-option',
  'no-bare-unknown',
  'no-enum',
  'no-duplicate-concept',
  'no-node-builtins-in-root',
]);
const SAMPLE_SOURCE = 'export type AiFailure = string;\n';
const CLEAN_SOURCE = 'export function one(): number {\n  return 1;\n}\n';
const EVERY_FOLDER_SOURCE = [
  "import 'node:fs';",
  'export type AiFailure = string;',
  'export declare function abortWhen(cancelCall: AbortSignal): void;',
  'export interface RetryOptions {',
  '  readonly times: number;',
  '  readonly delay: number;',
  '}',
  '',
].join('\n');
const SAME_SHAPE_SOURCE = [
  'export interface PollOptions {',
  '  readonly times: number;',
  '  readonly delay: number;',
  '}',
  '',
].join('\n');
const FOLDER_RULES: readonly string[] = Object.freeze([
  'casing',
  'signal-in-options',
  'no-duplicate-concept',
  'no-node-builtins-in-root',
]);

function jsonOf(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
  return isRecord(parsed) ? parsed : {};
}

function fieldOf(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function keysOf(value: unknown): readonly string[] {
  return isRecord(value) ? Object.keys(value).toSorted() : [];
}

function runMain(args: readonly string[]) {
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name !== 'NODE_OPTIONS'),
  );
  return spawnSync(execPath, [MAIN, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: environment,
    timeout: CHECK_TIMEOUT_MS,
  });
}

function everyFolderRoot(): string {
  return createFixtureRoot({
    demo: {
      files: {
        'project.json': JSON.stringify({ tags: ['scope:lib'] }),
        'src/index.ts': EVERY_FOLDER_SOURCE,
      },
    },
    other: SAME_SHAPE_SOURCE,
  });
}

function linesOf(stdout: string): readonly string[] {
  return stdout.split('\n').filter((line) => line !== '');
}

describe('lint-api package', () => {
  afterEach(removeFixtureRoots);

  it('[LAP-01] [regression] the entry exports the gate values and its manifest exports only the entry', async () => {
    const entry = await import('@better-effect/tools-lint-api');
    expect(Object.keys(entry).toSorted()).toStrictEqual([...PUBLIC_VALUES].toSorted());
    expect(entry.API_RULES.map(({ id }) => id)).toStrictEqual(RULE_IDS);
    expect(entry.SOURCE_CONDITION).toBe('@better-effect/source');
    const manifest = jsonOf(`${PACKAGE}/package.json`);
    expect(manifest).toMatchObject({ name: '@better-effect/tools-lint-api', private: true });
    expect(keysOf(manifest['exports'])).toStrictEqual(['.', './package.json']);
  });

  it('[LAP-02] [regression] the manifest needs only core, the kernel, tools-io and typescript, and the entry is a plain re-export list', () => {
    const manifest = jsonOf(`${PACKAGE}/package.json`);
    expect(keysOf(manifest['dependencies'])).toStrictEqual([
      '@better-effect/core',
      '@better-effect/kernel',
      '@better-effect/tools-io',
      'typescript',
    ]);
    const text = readFileSync(path.join(ROOT, `${PACKAGE}/src/index.ts`), 'utf8');
    expect(text).not.toContain('notImplemented');
    expect(text).not.toContain('tools/scripts');
  });

  it('[LAP-03] none of the moved files stays under tools/scripts (invalid)', () => {
    const present = MOVED_FILES.map((file) => `tools/scripts/${file}`).filter((file) =>
      existsSync(path.join(ROOT, file)),
    );
    expect(present).toStrictEqual([]);
    const leftovers = OLD_FOLDERS.flatMap((folder) =>
      existsSync(path.join(ROOT, folder)) ? readdirSync(path.join(ROOT, folder)) : [],
    ).filter((name) => name.startsWith('lint-api'));
    expect(leftovers).toStrictEqual(['lint-api-gate.ts']);
  });

  it('[LAP-05] [regression] the run entry prints no finding on a root with no finding and exits 0 without a source condition', () => {
    const ran = runMain([...PACKAGES_ARGS, createFixtureRoot({ demo: CLEAN_SOURCE })]);
    expect(ran.stdout).toBe('');
    expect(ran.status).toBe(0);
  });

  it('[LAP-06] [regression] a root with one finding prints the finding line and exits 1', () => {
    const root = createFixtureRoot({ demo: SAMPLE_SOURCE });
    const { findings } = reportOk(root);
    expect(findings).toHaveLength(1);
    const ran = runMain([...PACKAGES_ARGS, root]);
    expect(ran.status).toBe(1);
    expect(ran.stdout).toBe(`${findings.map(formatFinding).join('\n')}\n`);
  });

  it('[LAP-07] [regression] a root that cannot be checked exits 1 and names the cause (exceptional)', () => {
    const { build, fragments } = at(BROKEN_ROOTS, 0);
    const ran = runMain([...PACKAGES_ARGS, build()]);
    expect(ran.status).toBe(1);
    for (const fragment of fragments) {
      expect(ran.stderr).toContain(fragment);
    }
  });

  it('[LAP-08] [regression] the Nx project is a tool package whose gate target builds its dependencies first and sets no source condition', () => {
    const project = jsonOf(`${PACKAGE}/project.json`);
    expect(project).toMatchObject({
      name: 'tools-lint-api',
      tags: ['scope:tooling', 'type:tool'],
      targets: { run: { dependsOn: ['^build'] } },
    });
    const command = fieldOf(fieldOf(fieldOf(project, 'targets'), 'run'), 'options');
    expect(fieldOf(command, 'command')).toBe(`node ${MAIN} --packages packages`);
    expect(keysOf(fieldOf(project, 'targets'))).not.toContain('lint-api');
    expect(JSON.stringify(project)).not.toContain('--conditions');
  });

  it('[LAP-09] [regression] the folder of the packages comes from --packages, and every rule reads it (valid)', () => {
    const root = everyFolderRoot();
    const before = runMain([...PACKAGES_ARGS, root]);
    renameSync(path.join(root, 'packages'), path.join(root, 'libs'));
    const after = runMain(['--packages', 'libs', root]);
    expect([before.status, after.status]).toStrictEqual([1, 1]);
    for (const rule of FOLDER_RULES) {
      expect(before.stdout).toContain(`lint:api/${rule} `);
    }
    const moved = linesOf(after.stdout);
    expect(moved.every((line) => line.startsWith('libs/'))).toBe(true);
    expect(moved.map((line) => line.replace(/^libs\//, 'packages/'))).toStrictEqual(
      linesOf(before.stdout),
    );
  });

  it('[LAP-10] a run without the folder of the packages prints the usage and exits 1 (exceptional)', () => {
    for (const args of [[], ['--packages']]) {
      const ran = runMain(args);
      expect(ran.stdout).toBe('');
      expect(ran.stderr).toBe(`${USAGE}\n`);
      expect(ran.status).toBe(1);
    }
  });
});
