import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fail } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../../../../lint/src/catalogue.ts';
import { compatTable } from '../../../../lint/src/compat/table.ts';
import type { CatalogueRow } from '@better-effect/lint';
import type { LintHost } from '@better-effect/lint/internal';
import type { InternalSetting } from '@better-effect/lint/internal';
import { expandOptions, expandScope } from '../../../../lint/src/repo/scopes.ts';
import type { Scope } from '@better-effect/lint/internal';
import { settingsOf } from '../support/repo-lint.ts';
import { REPO_SCOPES, renderOxlintrc, repoRootBlocks as rootBlocks } from './repo-scopes.ts';
import type { HostBlock } from '@better-effect/lint/internal';
import { uncovered } from './root-coverage.ts';
import type { SettledRow } from './root-coverage.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const OXLINTRC = '.oxlintrc.json';
const REGENERATE = 'pnpm run gen:lint-config';
const PLUGIN_PREFIX = '@better-effect';

const GROUP_A: readonly string[] = Object.freeze([
  'explicit-return-type',
  'forward-signal',
  'no-floating-op',
  'no-orphan-promise',
  'no-raw-library-call',
  'no-retry-if',
  'no-undeclared-use',
  'no-unmapped-failure',
]);

const GROUP_B: readonly string[] = Object.freeze([
  'airlock-at-edges',
  'core-mcwa-only',
  'no-dynamic-span-name',
  'no-effect-import',
  'no-magic-option-values',
  'no-runtime-sniffing',
  'no-top-level-await',
  'no-unbounded-capacity',
  'no-unlisted-secret',
  'no-weakmap-side-table',
  'race-semantics',
  'see-link-resolves',
]);

const GROUP_B_COPIED: readonly string[] = Object.freeze([
  'airlock-at-edges',
  'core-mcwa-only',
  'no-runtime-sniffing',
  'no-top-level-await',
  'no-weakmap-side-table',
]);

const GROUP_C: readonly string[] = Object.freeze([
  'no-leaky-failure-body',
  'no-tag-on-data',
  'no-untyped-failure',
]);

const GROUP_D: readonly string[] = Object.freeze([
  'kernel-boundary',
  'no-comments',
  'suggest-extract',
  'no-io-outside-op',
]);

const MIGRATE_OXLINT: readonly string[] = Object.freeze([
  'migrate-cache',
  'migrate-combinators',
  'migrate-error-handling',
  'migrate-imports',
  'migrate-logging',
  'migrate-pipe',
  'migrate-resources',
  'migrate-run',
  'migrate-schedule',
  'migrate-schema',
  'migrate-services',
  'migrate-tagged-error',
  'migrate-time',
]);

const MIGRATE_ESLINT: readonly string[] = Object.freeze([
  'migrate-concurrency',
  'migrate-gen',
  'migrate-promise-interop',
]);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const ruleName = (id: string): string => `${PLUGIN_PREFIX}/${id}`;

const settled = (row: CatalogueRow): SettledRow => ({ ...row, internal: settingsOf(row) });

const SETTLED: readonly SettledRow[] = CATALOGUE.map(settled);

const rowByID = (id: string): SettledRow => {
  const found = SETTLED.find((candidate) => candidate.id === id);
  if (found === undefined) fail(`the catalogue has no row ${id}`);
  return found;
};

const entryOf = (setting: InternalSetting): unknown => {
  const options = setting.options ?? [];
  return options.length === 0
    ? setting.level
    : [setting.level, ...options.map((option) => expandOptions(option, REPO_SCOPES))];
};

const blockWithFiles = (
  blocks: readonly HostBlock[],
  files: readonly string[] | undefined,
): HostBlock | undefined => {
  const wanted = JSON.stringify(files ?? null);
  return blocks.find((block) => JSON.stringify(block.files ?? null) === wanted);
};

const entryAt = (host: LintHost, id: string, files: Scope | undefined): unknown =>
  blockWithFiles(
    rootBlocks(host),
    files === undefined ? undefined : expandScope(files, REPO_SCOPES),
  )?.rules[ruleName(id)];

const topEntryAt = (host: LintHost, id: string): unknown => entryAt(host, id, undefined);

const ourIDsIn = (host: LintHost): readonly string[] =>
  rootBlocks(host)
    .flatMap((block) => Object.keys(block.rules))
    .filter((name) => name.startsWith(`${PLUGIN_PREFIX}/`))
    .map((name) => name.slice(PLUGIN_PREFIX.length + 1));

const rootSettingsOf = (id: string): readonly InternalSetting[] =>
  rowByID(id).internal.filter((setting) => setting.gate === 'root');

const changedSettingsOf = (id: string): readonly InternalSetting[] =>
  rowByID(id).internal.filter((setting) => setting.gate === 'changed');

const lastPerFiles = (settings: readonly InternalSetting[]): readonly InternalSetting[] => {
  const byFiles = new Map<string, InternalSetting>();
  for (const setting of settings) byFiles.set(JSON.stringify(setting.files ?? null), setting);
  return [...byFiles.values()];
};

const asRoot = (settings: readonly InternalSetting[]): readonly InternalSetting[] =>
  settings.map((setting) => ({ ...setting, gate: 'root' }));

type ProbeFields = Partial<Omit<SettledRow, 'id'>> & { readonly id: string };

const probeRow = (fields: ProbeFields): SettledRow => {
  const { id, ...overrides } = fields;
  return {
    id,
    kind: 'enforce',
    goal: 'probe row for the coverage helper',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: [],
    host: ['oxlint'],
    internal: [],
    messages: {},
    status: 'built',
    docRow: 'probe',
    ...overrides,
  };
};

describe('[root-coverage][DL-135] every built rule is on at the repository root or in the off-at-root table', () => {
  it('[RCV-01] no built rule with a host is left uncovered by the coverage helper', () => {
    expect(uncovered(SETTLED)).toStrictEqual([]);
  });

  it('[RCV-02] the group B rules and the oxlint migrate rules are in the root oxlint blocks at the levels of their rows', () => {
    for (const id of GROUP_B) {
      const settings = rootSettingsOf(id);
      expect(settings.length > 0, `${id} has root settings`).toBe(true);
      if (GROUP_B_COPIED.includes(id)) {
        expect(settings, `${id} copies its changed settings`).toStrictEqual(
          asRoot(changedSettingsOf(id)),
        );
      }
      for (const setting of lastPerFiles(settings)) {
        expect(
          entryAt('oxlint', id, setting.files),
          `${id} at ${JSON.stringify(setting.files ?? null)}`,
        ).toStrictEqual(entryOf(setting));
      }
    }
    for (const id of MIGRATE_OXLINT) {
      const settings = rootSettingsOf(id);
      expect(settings.length > 0, `${id} has root settings`).toBe(true);
      for (const setting of settings) {
        expect(
          entryAt('oxlint', id, setting.files),
          `${id} at ${JSON.stringify(setting.files ?? null)}`,
        ).toStrictEqual(entryOf(setting));
      }
    }
    for (const id of GROUP_B.filter((candidate) => !GROUP_B_COPIED.includes(candidate))) {
      expect(topEntryAt('oxlint', id), `${id} at the top level`).toBe(rowByID(id).severity);
    }
    for (const id of MIGRATE_OXLINT) {
      expect(topEntryAt('oxlint', id), `${id} at the top level`).toBe(rowByID(id).severity);
    }
  });

  it('[RCV-03] the group C rules and the typed migrate rules are in the root eslint blocks', () => {
    for (const id of [...GROUP_C, ...MIGRATE_ESLINT]) {
      const settings = rootSettingsOf(id);
      expect(settings.length > 0, `${id} has root settings`).toBe(true);
      for (const setting of settings) {
        expect(
          entryAt('eslint', id, setting.files),
          `${id} at ${JSON.stringify(setting.files ?? null)}`,
        ).toStrictEqual(entryOf(setting));
      }
      expect(topEntryAt('eslint', id), `${id} at the top level`).toBe(rowByID(id).severity);
    }
  });

  it('[RCV-04] [regression] the typed rules of the issue text are in the eslint blocks and in no oxlint block', () => {
    const eslintIDs = ourIDsIn('eslint');
    const oxlintIDs = ourIDsIn('oxlint');
    for (const id of GROUP_A) {
      expect(eslintIDs, `${id} in the eslint blocks`).toContain(id);
      expect(oxlintIDs, `${id} not in the oxlint blocks`).not.toContain(id);
    }
  });

  it('[RCV-05] each rule with findings on main is a warning at the whole repo and an error on the changed files', () => {
    for (const id of GROUP_D) {
      expect(rootSettingsOf(id), `${id} is a warning at the whole repo`).toContainEqual(
        expect.objectContaining({ gate: 'root', level: 'warn' }),
      );
      expect(
        rootSettingsOf(id).filter(
          (setting) => setting.level === 'off' && setting.files === undefined,
        ),
        `${id} is off for the whole repo nowhere`,
      ).toStrictEqual([]);
      expect(changedSettingsOf(id).length > 0, `${id} keeps a changed setting`).toBe(true);
    }
    expect(changedSettingsOf('kernel-boundary')).toContainEqual({
      gate: 'changed',
      level: 'off',
      files: ['kernel'],
    });
    expect(REPO_SCOPES.kernel).toStrictEqual(['packages/kernel/**']);
    expect(changedSettingsOf('no-comments')).toContainEqual({ gate: 'changed', level: 'error' });
    expect(changedSettingsOf('suggest-extract')).toContainEqual({
      gate: 'changed',
      level: 'error',
    });
    expect(changedSettingsOf('no-io-outside-op')).toContainEqual({
      gate: 'changed',
      level: 'error',
      files: ['src', 'tool-package-src'],
    });
  });

  it('[RCV-06] a built rule with a host and no root setting is uncovered; a backlog, borrowed or hostless row is not audited', () => {
    const plain = probeRow({ id: 'probe-plain' });
    const backlog = probeRow({ id: 'probe-backlog', status: 'backlog' });
    const borrowed = probeRow({ id: 'probe-borrowed', kind: 'borrowed' });
    const hostless = probeRow({ id: 'probe-hostless', host: [] });
    const enabled = probeRow({
      id: 'probe-enabled',
      internal: [{ gate: 'root', level: 'error' }],
    });
    const warned = probeRow({
      id: 'probe-warned',
      internal: [{ gate: 'root', level: 'warn' }],
    });
    expect(uncovered([plain, backlog, borrowed, hostless, enabled, warned])).toStrictEqual([
      'probe-plain',
    ]);
  });

  it('[RCV-07] a root off setting is no coverage, with or without a reason or a file list (invalid)', () => {
    const off = probeRow({
      id: 'probe-off',
      internal: [{ gate: 'root', level: 'off', reason: 'off for the repository' }],
    });
    const filed = probeRow({
      id: 'probe-filed',
      internal: [{ gate: 'root', level: 'off', files: ['kernel'], reason: 'a file list' }],
    });
    expect(uncovered([off, filed])).toStrictEqual(['probe-filed', 'probe-off']);
  });

  it('[RCV-09] each compat rule is in the root oxlint blocks at the top level as an error', () => {
    for (const piece of compatTable()) {
      expect(topEntryAt('oxlint', piece.ruleId), piece.ruleId).toBe('error');
    }
  });

  it('[RCV-08] the committed oxlint config is the rendered config and holds the group B and oxlint migrate names', () => {
    const generated = renderOxlintrc();
    const checkedIn = readFileSync(path.join(REPO_ROOT, OXLINTRC), 'utf8');
    expect(generated === checkedIn, REGENERATE).toBe(true);
    const parsed: unknown = JSON.parse(checkedIn);
    const top = isRecord(parsed) && isRecord(parsed['rules']) ? Object.keys(parsed['rules']) : [];
    const overrides =
      isRecord(parsed) && Array.isArray(parsed['overrides'])
        ? parsed['overrides'].flatMap((override) =>
            isRecord(override) && isRecord(override['rules']) ? Object.keys(override['rules']) : [],
          )
        : [];
    const names = [...top, ...overrides];
    for (const id of [...GROUP_B, ...MIGRATE_OXLINT]) {
      expect(names, `${ruleName(id)} in the committed config`).toContain(ruleName(id));
    }
  });
});
