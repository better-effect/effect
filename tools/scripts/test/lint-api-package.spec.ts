import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { formatFinding } from '@better-effect/tools-lint-api';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import { reportOk } from './support/lint-api-entries.ts';
import { BROKEN_ROOTS, CHECK_TIMEOUT_MS, at } from './support/lint-api-spec-helpers.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE = 'packages/tools/lint-api';
const MAIN = `${PACKAGE}/src/main.ts`;
const ALLOW_FILE = `${PACKAGE}/lint-api-casing-allow.json`;
const OLD_FOLDERS: readonly string[] = Object.freeze(['tools/scripts', 'tools/scripts/lint-api']);
const MOVED_FILES: readonly string[] = Object.freeze([
  'lint-api.ts',
  'lint-api-casing-allow-error.ts',
  'lint-api-casing-allow.ts',
  'lint-api-casing-names.ts',
  'lint-api-casing-spelling.ts',
  'lint-api-members.ts',
  'lint-api-model.ts',
  'lint-api-no-bare-unknown.ts',
  'lint-api-no-enum.ts',
  'lint-api-signals.ts',
  'lint-api-signals-sites.ts',
  'lint-api-symbols.ts',
  'lint-api-casing-allow.json',
  'lint-api/boolean-is-prefix.ts',
  'lint-api/bytes-are-uint8array.ts',
  'lint-api/bytes-generic-forms.ts',
  'lint-api/bytes-walk.ts',
  'lint-api/callback-signal-last.ts',
  'lint-api/casing.ts',
  'lint-api/no-date-object.ts',
  'lint-api/factory-naming.ts',
  'lint-api/mirrors-tag.ts',
  'lint-api/no-negative-option.ts',
  'lint-api/signal-in-options.ts',
  'lint-api/sync-twin-naming.ts',
]);
const PUBLIC_VALUES: readonly string[] = Object.freeze([
  'API_RULES',
  'CASING_ALLOW_FILE',
  'DATE_OBJECT_MESSAGE',
  'NO_DATE_OBJECT_RULE',
  'SOURCE_CONDITION',
  'UNRESOLVED_TYPE_MESSAGE',
  'UNKNOWN_ROLE_NAMES',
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
  'factoryNaming',
  'formatFinding',
  'isTypeOnly',
  'mirroredDeclarations',
  'mirrorsTag',
  'noBareUnknown',
  'noDateObject',
  'noEnum',
  'noNegativeOption',
  'optionMembers',
  'outputRoots',
  'publicCallables',
  'publicEntries',
  'publicNames',
  'publicSignatureSites',
  'publicTypePositions',
  'readExceptions',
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
]);
const SAMPLE_SOURCE = 'export type AiFailure = string;\n';

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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

describe('lint-api package', () => {
  afterEach(removeFixtureRoots);

  it('[LAP-01] the entry exports the gate values and its manifest exports only the entry', async () => {
    const entry = await import('@better-effect/tools-lint-api');
    expect(Object.keys(entry).toSorted()).toStrictEqual([...PUBLIC_VALUES].toSorted());
    expect(entry.API_RULES.map(({ id }) => id)).toStrictEqual(RULE_IDS);
    expect(entry.SOURCE_CONDITION).toBe('@better-effect/source');
    const manifest = jsonOf(`${PACKAGE}/package.json`);
    expect(manifest).toMatchObject({ name: '@better-effect/tools-lint-api', private: true });
    expect(keysOf(manifest['exports'])).toStrictEqual(['.', './package.json']);
  });

  it('[LAP-02] the manifest needs only core, the kernel and typescript, and the entry is a plain re-export list', () => {
    const manifest = jsonOf(`${PACKAGE}/package.json`);
    expect(keysOf(manifest['dependencies'])).toStrictEqual([
      '@better-effect/core',
      '@better-effect/kernel',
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
    expect(leftovers).toStrictEqual([]);
  });

  it('[LAP-04] the casing allow list lives in the package and the entry names it', async () => {
    const entry = await import('@better-effect/tools-lint-api');
    expect(entry.CASING_ALLOW_FILE).toBe(ALLOW_FILE);
    expect(existsSync(path.join(ROOT, ALLOW_FILE))).toBe(true);
    expect(existsSync(path.join(ROOT, 'tools/scripts/lint-api-casing-allow.json'))).toBe(false);
  });

  it('[LAP-05] the run entry prints no finding on the repository and exits 0 without a source condition', () => {
    const ran = runMain([]);
    expect(ran.stdout).toBe('');
    expect(ran.status).toBe(0);
  });

  it('[LAP-06] a root with one finding prints the finding line and exits 1', () => {
    const root = createFixtureRoot({ demo: SAMPLE_SOURCE });
    const { findings } = reportOk(root);
    expect(findings).toHaveLength(1);
    const ran = runMain([root]);
    expect(ran.status).toBe(1);
    expect(ran.stdout).toBe(`${findings.map(formatFinding).join('\n')}\n`);
  });

  it('[LAP-07] a root that cannot be checked exits 1 and names the cause (exceptional)', () => {
    const { build, fragments } = at(BROKEN_ROOTS, 0);
    const ran = runMain([build()]);
    expect(ran.status).toBe(1);
    for (const fragment of fragments) {
      expect(ran.stderr).toContain(fragment);
    }
  });

  it('[LAP-08] the Nx project is a tool package whose gate target builds its dependencies first and sets no source condition', () => {
    const project = jsonOf(`${PACKAGE}/project.json`);
    expect(project).toMatchObject({
      name: 'tools-lint-api',
      tags: ['scope:tooling', 'type:tool'],
      targets: { 'lint-api': { dependsOn: ['^build'] } },
    });
    const command = fieldOf(fieldOf(fieldOf(project, 'targets'), 'lint-api'), 'options');
    expect(fieldOf(command, 'command')).toBe(`node ${MAIN}`);
    expect(JSON.stringify(project)).not.toContain('--conditions');
  });
});
