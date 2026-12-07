import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import type { CatalogueRow, PresetName } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { rules } from '../src/rules/index.ts';
import {
  PLUGIN_PREFIX,
  borrowed,
  buildPresets,
  configs,
  plugin,
  presets,
  renderOxlintPreset,
} from '../src/presets.ts';
import type { BorrowedRule, FlatConfigEntry, PresetRules } from '../src/presets.ts';

const PRESET_NAMES: readonly string[] = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'migrate-from-effect',
  'adopt',
];
const TYPE_CHECKED_BASE: Readonly<Record<string, string | undefined>> = {
  'recommended-type-checked': 'recommended',
  'strict-type-checked': 'strict',
};
const presetMap: Readonly<Record<string, PresetRules | undefined>> = presets;

function presetOf(name: string): PresetRules {
  return presetMap[name] ?? {};
}

const configMap: Readonly<Record<string, readonly FlatConfigEntry[] | undefined>> = configs;

function pluginConfigMap(): Readonly<Record<string, readonly FlatConfigEntry[] | undefined>> {
  return plugin.configs;
}
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const PNPM_ENV_KEYS: readonly string[] = ['PATH', 'HOME'];
const OXLINT_LIST_TIMEOUT_MS = 30_000;

function fullId(id: string): string {
  return `${PLUGIN_PREFIX}/${id}`;
}

function borrowedIds(): ReadonlySet<string> {
  return new Set([...borrowed.recommended, ...borrowed.typed].map((rule) => rule.id));
}

const CORE_BORROWED: ReadonlySet<string> = new Set(
  borrowed.recommended.filter((rule) => !rule.id.includes('/')).map((rule) => rule.id),
);

const BASE_ROW: CatalogueRow = {
  id: 'no-pipe-chains',
  kind: 'enforce',
  goal: 'a synthetic row for preset generation cases',
  severity: 'warn',
  needs: 'syntax',
  fix: 'none',
  engine: 'L1',
  presets: ['recommended', 'strict'],
  messages: {},
  status: 'built',
  docRow: 'test',
  host: ['eslint', 'oxlint', 'rslint'],
  internal: [],
};

function row(id: string): CatalogueRow | undefined {
  return rowOf(id);
}

function expectKnownRules(name: string, entries: readonly FlatConfigEntry[]): void {
  for (const entry of entries) {
    expect(entry.plugins[PLUGIN_PREFIX], name).toBe(plugin);
    for (const id of Object.keys(entry.rules)) {
      expect(
        id.startsWith(`${PLUGIN_PREFIX}/`) || borrowedIds().has(id) || CORE_BORROWED.has(id),
        `${name}: ${id}`,
      ).toBe(true);
    }
  }
}

function oxlintJson(name: string): {
  jsPlugins: unknown;
  rules: Record<string, unknown>;
} {
  const text = readFileSync(path.join(PACKAGE_ROOT, 'presets/oxlint', `${name}.json`), 'utf8');
  const parsed: unknown = JSON.parse(text);
  const jsPlugins = isRecord(parsed) ? parsed['jsPlugins'] : undefined;
  const ruleMap = isRecord(parsed) ? parsed['rules'] : undefined;
  return { jsPlugins, rules: isRecord(ruleMap) ? { ...ruleMap } : {} };
}

interface CommandRun {
  readonly error?: Error | undefined;
  readonly signal: string | null;
  readonly status: number | null;
  readonly stdout: string | null;
}

type RuleList =
  | { readonly kind: 'ids'; readonly ids: ReadonlySet<string> }
  | { readonly kind: 'failed'; readonly message: string; readonly cause: unknown };

const OXLINT_RULES_COMMAND = 'oxlint --rules --format=json';

function failed(reason: string, cause?: unknown): RuleList {
  return { kind: 'failed', message: `${OXLINT_RULES_COMMAND} ${reason}`, cause };
}

function ruleIdsOf(parsed: unknown): Set<string> {
  const ids = new Set<string>();
  const entries: readonly unknown[] = Array.isArray(parsed) ? parsed : [];
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const scope = entry['scope'];
    const value = entry['value'];
    if (typeof scope !== 'string' || typeof value !== 'string') continue;
    ids.add(scope === 'eslint' ? value : `${scope}/${value}`);
  }
  return ids;
}

async function oxlintRuleIds(run: CommandRun): Promise<RuleList> {
  if (run.error !== undefined) return failed(`could not start: ${run.error.message}`, run.error);
  if (run.signal !== null) return failed(`was stopped by signal ${run.signal}`);
  if (run.status !== 0) return failed(`exited with status ${String(run.status)}`);
  const stdout = run.stdout ?? '';
  if (stdout.trim() === '') return failed('printed nothing');
  const [parsing] = await Promise.allSettled([
    Promise.resolve(stdout).then((text): unknown => JSON.parse(text)),
  ]);
  if (parsing.status === 'rejected') return failed('did not print JSON', parsing.reason);
  const ids = ruleIdsOf(parsing.value);
  if (ids.size === 0) return failed('listed no rules');
  return { kind: 'ids', ids };
}

async function oxlintBuiltinIds(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ReadonlySet<string>> {
  const list = await oxlintRuleIds(
    spawnSync('pnpm', ['oxlint', '--rules', '--format=json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env,
    }),
  );
  expect(list.kind, JSON.stringify(list)).toBe('ids');
  return list.kind === 'ids' ? list.ids : new Set<string>();
}

describe('[presets] generated presets', () => {
  it('[presets] every preset member is a registered rule or a borrowed rule id; no backlog row is present', () => {
    const backlog = new Set(
      CATALOGUE.filter((candidate) => candidate.status === 'backlog').map((r) => fullId(r.id)),
    );
    const registered = new Set(Object.keys(rules).map(fullId));
    const borrowedSet = borrowedIds();
    for (const name of PRESET_NAMES) {
      for (const id of Object.keys(presetOf(name))) {
        expect(registered.has(id) || borrowedSet.has(id), `${name}: ${id}`).toBe(true);
        expect(backlog.has(id), `${name}: backlog ${id}`).toBe(false);
      }
    }
    expect(Object.keys(presets.recommended).length).toBeGreaterThan(0);
  });

  it('[presets] migrate-from-effect contains every migrate rule and no-effect-import at error', () => {
    const migrate = presets['migrate-from-effect'];
    const expected = CATALOGUE.filter(
      (r) => r.status === 'built' && (r.kind === 'migrate' || r.id === 'no-effect-import'),
    );
    expect(expected.length).toBeGreaterThanOrEqual(15);
    for (const r of expected) expect(migrate[fullId(r.id)], r.id).toBe('error');
  });

  it('[presets] recommended contains no migrate rule and no explicit-return-type', () => {
    const recommended = presets.recommended;
    for (const r of CATALOGUE.filter((candidate) => candidate.kind === 'migrate')) {
      expect(recommended[fullId(r.id)], r.id).toBeUndefined();
    }
    expect(recommended[fullId('explicit-return-type')]).toBeUndefined();
    expect(recommended[fullId('no-pipe-chains')]).toBe(row('no-pipe-chains')?.severity);
  });

  it('[presets] strict raises every warn to error', () => {
    const { recommended, strict } = presets;
    expect(Object.keys(recommended).length).toBeGreaterThan(0);
    for (const id of Object.keys(recommended)) expect(Object.keys(strict), id).toContain(id);
    for (const [id, level] of Object.entries(recommended)) {
      expect(strict[id], id).toBe(level === 'warn' ? 'error' : level);
    }
    expect(Object.values(strict).includes('warn')).toBe(false);
  });

  it('[presets] recommended-type-checked holds the type rows of recommended and strict-type-checked the type rows of strict', () => {
    const typedRows = CATALOGUE.filter(
      (r) => r.status === 'built' && r.needs === 'types' && r.kind !== 'borrowed',
    );
    expect(typedRows).toHaveLength(6);
    const inRecommended = typedRows.filter((r) => r.presets.includes('recommended'));
    expect(inRecommended).toHaveLength(4);
    expect(Object.keys(presetOf('recommended-type-checked')).sort()).toEqual(
      inRecommended.map((r) => fullId(r.id)).sort(),
    );
    expect(Object.keys(presetOf('strict-type-checked')).sort()).toEqual(
      typedRows.map((r) => fullId(r.id)).sort(),
    );
  });

  it('[presets] borrowed holds the recommended and typed lists only: the repository rules live in the catalogue rows', () => {
    expect(Object.keys(borrowed).sort()).toEqual(['recommended', 'typed']);
  });

  it('[presets] oxlint JSON presets parse and reference only rule ids that oxlint or the plugin provides', async () => {
    const builtins = await oxlintBuiltinIds();
    const ours = new Set(Object.keys(rules).map(fullId));
    for (const name of ['recommended', 'migrate-from-effect']) {
      const json = oxlintJson(name);
      expect(Array.isArray(json.jsPlugins), `${name} jsPlugins`).toBe(true);
      const ruleIds = Object.keys(json.rules);
      expect(ruleIds.length, name).toBeGreaterThan(0);
      for (const id of ruleIds)
        expect(ours.has(id) || builtins.has(id), `${name}: ${id}`).toBe(true);
    }
  });

  it(
    "[presets] exceptional: oxlint's rule list does not depend on who runs it",
    async () => {
      const person: NodeJS.ProcessEnv = Object.fromEntries(
        Object.entries(process.env).filter(([key]) => PNPM_ENV_KEYS.includes(key)),
      );
      const idsIn = async (env: NodeJS.ProcessEnv): Promise<readonly string[]> =>
        sorted([...(await oxlintBuiltinIds(env))]);
      const agent = await idsIn({ ...person, AI_AGENT: '1' });
      expect(agent).toContain('no-empty');
      expect(await idsIn(person)).toEqual(agent);
      expect(await idsIn({ ...person, GITHUB_ACTIONS: 'true' })).toEqual(agent);
    },
    OXLINT_LIST_TIMEOUT_MS,
  );

  it('[presets] exceptional: a rule-list command that could not start, was stopped or exited non-zero is never trusted', async () => {
    const missing = spawnSync('be-no-such-command-712', [], { encoding: 'utf8' });
    expect(await oxlintRuleIds(missing)).toEqual({
      kind: 'failed',
      message:
        'oxlint --rules --format=json could not start: spawnSync be-no-such-command-712 ENOENT',
      cause: missing.error,
    });
    expect(await oxlintRuleIds({ signal: 'SIGTERM', status: null, stdout: '' })).toMatchObject({
      kind: 'failed',
      message: 'oxlint --rules --format=json was stopped by signal SIGTERM',
    });
    const validList = '[{"scope":"eslint","value":"no-empty"}]';
    expect(await oxlintRuleIds({ signal: null, status: 2, stdout: validList })).toMatchObject({
      kind: 'failed',
      message: 'oxlint --rules --format=json exited with status 2',
    });
  });

  it('[presets] an empty or unreadable oxlint rule list fails with a message naming the command (invalid)', async () => {
    const reading = async (stdout: string | null): Promise<RuleList> =>
      oxlintRuleIds({ signal: null, status: 0, stdout });
    for (const stdout of [null, ' ']) {
      expect(await reading(stdout), String(stdout)).toMatchObject({
        kind: 'failed',
        message: 'oxlint --rules --format=json printed nothing',
      });
    }
    expect(await reading('| no-empty | eslint |')).toMatchObject({
      kind: 'failed',
      message: 'oxlint --rules --format=json did not print JSON',
      cause: { name: 'SyntaxError' },
    });
    for (const stdout of ['[]', '[{"scope":1}]']) {
      expect(await reading(stdout), stdout).toMatchObject({
        kind: 'failed',
        message: 'oxlint --rules --format=json listed no rules',
      });
    }
  });

  it('[presets] oxlint JSON presets equal the generated presets (no drift)', () => {
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      const generated: PresetRules = presetOf(name);
      const json = oxlintJson(name).rules;
      const typed = new Set(
        CATALOGUE.filter((candidate) => candidate.needs === 'types').map((r) => fullId(r.id)),
      );
      for (const [id, level] of Object.entries(generated)) {
        expect(json[id], `${name}: ${id}`).toBe(typed.has(id) ? undefined : level);
      }
    }
  });

  it('[presets] presets are generated from the rows given to buildPresets', () => {
    const built = { ...BASE_ROW, id: 'no-pipe-chains' };
    const migrate = {
      ...BASE_ROW,
      id: 'migrate-gen',
      kind: 'migrate' as const,
      presets: ['migrate-from-effect' as const],
    };
    const backlog: CatalogueRow = { ...BASE_ROW, id: 'future-rule', status: 'backlog' };
    const result = buildPresets([built, migrate, backlog]);
    expect(Object.keys(result.recommended)).toEqual([fullId('no-pipe-chains')]);
    expect(result.recommended[fullId('no-pipe-chains')]).toBe(built.severity);
    expect(result['migrate-from-effect'][fullId('migrate-gen')]).toBe('error');
    expect(JSON.stringify(result)).not.toContain('future-rule');
  });

  it('[presets] the plugin object carries meta, rules, flat configs and the borrowed lists', () => {
    expect(plugin.meta.name.length).toBeGreaterThan(0);
    expect(plugin.meta.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(Object.keys(plugin.rules).sort()).toEqual(Object.keys(rules).sort());
    expect(plugin.borrowed).toBe(borrowed);
    for (const name of PRESET_NAMES) {
      const entries = configMap[name] ?? [];
      expect(entries.length, name).toBeGreaterThan(0);
      expect(pluginConfigMap()[name]).toBe(entries);
      expectKnownRules(name, entries);
    }
  });

  it('[presets] a type-checked tier has the entries of its base tier first and more of its own', () => {
    for (const [name, base] of Object.entries(TYPE_CHECKED_BASE)) {
      const entries = configMap[name] ?? [];
      const baseEntries = configMap[base ?? ''] ?? [];
      expect(baseEntries.length, name).toBeGreaterThan(0);
      expect(entries.length, name).toBeGreaterThan(baseEntries.length);
      const shape = (list: readonly FlatConfigEntry[]): readonly unknown[] =>
        list.map((entry) => [entry.name, entry.rules]);
      expect(shape(entries.slice(0, baseEntries.length)), name).toEqual(shape(baseEntries));
    }
  });

  it('[presets] a plain tier has the rule entry and the TypeScript-only entry', () => {
    for (const name of PRESET_NAMES.filter((tier) => TYPE_CHECKED_BASE[tier] === undefined)) {
      const entries = configMap[name] ?? [];
      expect(entries, name).toHaveLength(2);
      expect(entries[1]?.files, name).toEqual(['**/*.ts']);
    }
  });
});

const isCatalogueRow = (value: unknown): value is CatalogueRow => isRecord(value);

function syntheticRow(id: string, presetNames: readonly string[], kind = 'enforce'): CatalogueRow {
  const row: unknown = {
    ...BASE_ROW,
    id,
    kind,
    presets: presetNames,
    status: 'built',
  };
  return isCatalogueRow(row) ? row : BASE_ROW;
}

type NamedPresets = Readonly<Record<string, PresetRules | undefined>>;

describe('[presets] strict, borrowed and flagged rows', () => {
  it('[presets] a letter-S row is in strict only', () => {
    const result: NamedPresets = buildPresets([syntheticRow('s-only', ['strict'])]);
    expect(Object.keys(result['strict'] ?? {})).toEqual([fullId('s-only')]);
    expect(result['recommended']).toEqual({});
    expect(result['migrate-from-effect']).toEqual({});
  });

  it('[presets] a row naming a preset the catalogue does not know is left out of every preset', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow('i-only', ['internal']),
      syntheticRow('nope-only', ['nope']),
      syntheticRow('s-only', ['strict']),
    ]);
    expect(Object.keys(result).sort()).toEqual([
      'adopt',
      'migrate-from-effect',
      'recommended',
      'recommended-type-checked',
      'strict',
      'strict-type-checked',
    ]);
    for (const [name, rows] of Object.entries(result)) {
      const ids = Object.keys(rows ?? {});
      expect(ids, name).not.toContain(fullId('i-only'));
      expect(ids, name).not.toContain(fullId('nope-only'));
    }
    expect(Object.keys(result['strict'] ?? {})).toEqual([fullId('s-only')]);
  });

  it('[presets] a borrowed row produces no @better-effect key in any preset (exceptional)', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow(
        'third-party-rule',
        ['recommended', 'strict', 'recommended-type-checked'],
        'borrowed',
      ),
    ]);
    for (const [name, rulesOfPreset] of Object.entries(result)) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toEqual([]);
    }
  });

  it('[presets] a flagged row (no presets) is in no preset', () => {
    const result: NamedPresets = buildPresets([syntheticRow('flagged-rule', [])]);
    for (const [name, rulesOfPreset] of Object.entries(result)) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toEqual([]);
    }
  });

  it('[presets] plugin.configs has no internal key and the package exports no repoConfigs', async () => {
    expect('internal' in plugin.configs).toBe(false);
    expect('internal' in presets).toBe(false);
    const loadedPresets: Readonly<Record<string, unknown>> = await import('../src/presets.ts');
    const loadedEntry: Readonly<Record<string, unknown>> = await import('../src/index.ts');
    expect('repoConfigs' in loadedPresets).toBe(false);
    expect('repoConfigs' in loadedEntry).toBe(false);
  });
});

describe('[presets] borrowed lists', () => {
  const lists: Readonly<Record<string, readonly BorrowedRule[] | undefined>> = {
    ...borrowed,
  };

  it('[presets] borrowed.typed holds the two typescript-eslint promise rules with their options', () => {
    const typed = lists['typed'] ?? [];
    const floating = typed.find((rule) => rule.id === '@typescript-eslint/no-floating-promises');
    expect(floating?.options).toEqual([{ ignoreVoid: false, ignoreIIFE: false }]);
    expect(typed.map((rule) => rule.id)).toContain('@typescript-eslint/no-misused-promises');
  });

  it('[presets] borrowed.recommended holds @typescript-eslint/no-namespace', () => {
    const recommended = lists['recommended'] ?? [];
    expect(recommended.map((rule) => rule.id)).toContain('@typescript-eslint/no-namespace');
  });

  it('[presets] every borrowed rule carries a non-empty agent note (invalid when blank)', () => {
    const all = Object.values(lists).flatMap((list) => list ?? []);
    expect(all.length).toBeGreaterThanOrEqual(7);
    for (const rule of all) expect(rule.note.trim().length, rule.id).toBeGreaterThan(0);
  });
});

const RECOMMENDED_IDS: readonly string[] = [
  'no-unsafe-transient',
  'explicit-scope-exit',
  'forward-signal',
  'loop-checks-signal',
  'max-wrapper-depth',
  'name-your-ops',
  'no-ambient-clock',
  'no-ambient-deps',
  'no-catch-all-in-op',
  'no-detached-work',
  'no-duration-string',
  'no-effect-data-shape',
  'no-escaping-lease-value',
  'no-fail-without-return',
  'no-floating-op',
  'no-floating-spawn',
  'no-generator-ops',
  'no-generic-error',
  'no-handle-in-op-body',
  'no-ignored-outcome',
  'no-instanceof-failure',
  'no-instant-network-retry',
  'no-leaked-secret',
  'no-manual-release',
  'no-nested-run',
  'no-nonexhaustive-switch',
  'no-orphan-promise',
  'no-pipe-chains',
  'no-platform-duplicate',
  'no-promise-all-in-op',
  'no-raw-throwing-call',
  'no-renamed-api',
  'no-result-in-factory',
  'no-retry-if',
  'no-shared-op-state',
  'no-signal-swallow',
  'no-suspicious-duration',
  'no-name-class-mismatch',
  'no-throw-in-op',
  'no-throwing-parse',
  'no-unannotated-factory',
  'no-unbounded-repeat',
  'no-underscore-tag',
  'no-unfiltered-retry',
  'no-undeclared-use',
  'no-unmapped-failure',
  'no-unused-deps',
  'no-use-in-stream-callback',
  'require-abandon-after',
  'require-using',
  'no-duplicate-error-name',
  'unwrap-at-edges',
];

const RECOMMENDED_WARN: readonly string[] = [
  'loop-checks-signal',
  'no-ambient-clock',
  'no-ambient-deps',
  'no-escaping-lease-value',
  'no-handle-in-op-body',
  'no-ignored-outcome',
  'no-instant-network-retry',
  'no-manual-release',
  'no-promise-all-in-op',
  'no-raw-throwing-call',
  'no-shared-op-state',
  'no-signal-swallow',
  'no-suspicious-duration',
  'no-throwing-parse',
  'no-unbounded-repeat',
  'no-unfiltered-retry',
  'no-unused-deps',
  'no-use-in-stream-callback',
];

const STRICT_EXTRA: readonly string[] = [
  'no-dynamic-span-name',
  'no-leaky-failure-body',
  'no-tag-on-data',
  'no-unbounded-capacity',
  'no-unlisted-secret',
  'suggest-extract',
];

const MIGRATE_EXTRA: readonly string[] = [
  'migrate-cache',
  'migrate-combinators',
  'migrate-concurrency',
  'migrate-error-handling',
  'migrate-gen',
  'migrate-imports',
  'migrate-logging',
  'migrate-pipe',
  'migrate-promise-interop',
  'migrate-resources',
  'migrate-run',
  'migrate-schedule',
  'migrate-schema',
  'migrate-services',
  'migrate-tagged-error',
  'migrate-time',
  'no-effect-import',
  'race-semantics',
];

const INTERNAL_EXTRA: readonly string[] = [
  'core-mcwa-only',
  'no-top-level-await',
  'no-runtime-sniffing',
  'kernel-boundary',
  'airlock-at-edges',
  'no-magic-option-values',
  'no-weakmap-side-table',
];

const TYPES_ROWS: readonly string[] = [
  'no-leaky-failure-body',
  'no-orphan-promise',
  'no-retry-if',
  'no-tag-on-data',
  'no-undeclared-use',
  'no-unmapped-failure',
];

const RECOMMENDED_TYPES_ROWS: readonly string[] = [
  'no-orphan-promise',
  'no-retry-if',
  'no-undeclared-use',
  'no-unmapped-failure',
];

const BACKLOG_IDS: readonly string[] = ['no-conflicting-dep-names'];

function sorted(ids: readonly string[]): string[] {
  return [...ids].sort();
}

function plainIds(rulesOfPreset: PresetRules): string[] {
  return sorted(Object.keys(rulesOfPreset).map((id) => id.slice(`${PLUGIN_PREFIX}/`.length)));
}

describe('[presets] literal member lists (T-990 drift test)', () => {
  it('[presets] recommended holds exactly the listed rules (52) with the listed warnings', () => {
    expect(RECOMMENDED_IDS).toHaveLength(52);
    expect(plainIds(presets.recommended)).toEqual(sorted(RECOMMENDED_IDS));
    for (const id of RECOMMENDED_IDS) {
      expect(presets.recommended[fullId(id)], id).toBe(
        RECOMMENDED_WARN.includes(id) ? 'warn' : 'error',
      );
    }
  });

  it('[presets] strict holds recommended plus the six strict rows, all at error', () => {
    expect(plainIds(presets.strict)).toEqual(sorted([...RECOMMENDED_IDS, ...STRICT_EXTRA]));
    expect(Object.keys(presets.strict)).toHaveLength(58);
    expect(new Set(Object.values(presets.strict))).toEqual(new Set(['error']));
  });

  it('[presets] migrate-from-effect holds recommended plus race-semantics, no-effect-import and the 16 migrate rules', () => {
    expect(MIGRATE_EXTRA).toHaveLength(18);
    expect(plainIds(presets['migrate-from-effect'])).toEqual(
      sorted([...RECOMMENDED_IDS, ...MIGRATE_EXTRA]),
    );
    expect(Object.keys(presets['migrate-from-effect'])).toHaveLength(70);
    expect(new Set(Object.values(presets['migrate-from-effect']))).toEqual(new Set(['error']));
  });

  it('[presets] recommended-type-checked holds exactly the four needs-types rows of recommended', () => {
    expect(plainIds(presetOf('recommended-type-checked'))).toEqual(sorted(RECOMMENDED_TYPES_ROWS));
    for (const id of RECOMMENDED_TYPES_ROWS) {
      expect(presetOf('recommended-type-checked')[fullId(id)], id).toBe(
        presets.recommended[fullId(id)],
      );
    }
  });

  it('[presets] strict-type-checked holds exactly the six needs-types rows, all at error', () => {
    expect(plainIds(presetOf('strict-type-checked'))).toEqual(sorted(TYPES_ROWS));
    expect(new Set(Object.values(presetOf('strict-type-checked')))).toEqual(new Set(['error']));
  });

  it('[presets] the oxlint JSON presets hold the preset minus the needs-types rows, with the preset levels', () => {
    const cases: readonly (readonly [PresetName, readonly string[]])[] = [
      ['recommended', RECOMMENDED_IDS],
      ['migrate-from-effect', [...RECOMMENDED_IDS, ...MIGRATE_EXTRA]],
    ];
    for (const [name, ids] of cases) {
      const expected = sorted(ids.filter((id) => !TYPES_ROWS.includes(id)));
      const json = oxlintJson(name).rules;
      expect(
        sorted(
          Object.keys(json)
            .filter((id) => id.startsWith(`${PLUGIN_PREFIX}/`))
            .map((id) => id.slice(`${PLUGIN_PREFIX}/`.length)),
        ),
        name,
      ).toEqual(expected);
      expect(json['no-empty'], name).toEqual(['error', { allowEmptyCatch: false }]);
      for (const id of expected)
        expect(json[fullId(id)], `${name}: ${id}`).toBe(presetOf(name)[fullId(id)]);
    }
    expect(Object.keys(oxlintJson('recommended').rules)).toHaveLength(54);
    expect(Object.keys(oxlintJson('migrate-from-effect').rules)).toHaveLength(68);
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(oxlintJson(name).rules['typescript/consistent-type-imports'], name).toEqual([
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
      ]);
    }
    for (const id of ['no-eval', 'no-new-func']) {
      expect(oxlintJson('recommended').rules[id], id).toBe('error');
      expect(oxlintJson('migrate-from-effect').rules[id], id).toBeUndefined();
    }
  });

  it('[presets] race-semantics is in migrate-from-effect only', () => {
    expect(row('race-semantics')?.status).toBe('built');
    expect(Object.keys(rules)).toContain('race-semantics');
    expect(presets['migrate-from-effect'][fullId('race-semantics')]).toBe('error');
    for (const name of PRESET_NAMES.filter((n) => n !== 'migrate-from-effect')) {
      expect(Object.keys(presetOf(name)), name).not.toContain(fullId('race-semantics'));
    }
  });

  it('[presets] no-unused-deps is registered, built, and in recommended (warn), strict and migrate-from-effect', () => {
    expect(row('no-unused-deps')?.status).toBe('built');
    expect(Object.keys(rules)).toContain('no-unused-deps');
    expect(presets.recommended[fullId('no-unused-deps')]).toBe('warn');
    expect(presets.strict[fullId('no-unused-deps')]).toBe('error');
    expect(presets['migrate-from-effect'][fullId('no-unused-deps')]).toBe('error');
    for (const name of ['recommended-type-checked', 'strict-type-checked']) {
      expect(Object.keys(presetOf(name)), name).not.toContain(fullId('no-unused-deps'));
    }
  });

  it('[presets] no built plugin row is left out of every preset except explicit-return-type (PT-15), the flagged no-comments (until #1158) and the repository-only rows', () => {
    const inSome = new Set(PRESET_NAMES.flatMap((name) => Object.keys(presetOf(name))));
    const left = CATALOGUE.filter(
      (r) => r.status === 'built' && r.kind !== 'borrowed' && !inSome.has(fullId(r.id)),
    ).map((r) => r.id);
    expect(sorted(left)).toEqual(
      sorted(['explicit-return-type', 'no-comments', ...INTERNAL_EXTRA]),
    );
  });

  it('[NC-17][regression] no-comments is in no generated preset and in neither oxlint JSON preset', () => {
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presetOf(name)), name).not.toContain(fullId('no-comments'));
    }
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(Object.keys(oxlintJson(name).rules), name).not.toContain(fullId('no-comments'));
    }
  });

  it('[presets] the dropped explicit-concurrency (DL-59) is not registered and in no preset (exceptional)', () => {
    expect(Object.keys(rules)).not.toContain('explicit-concurrency');
    expect(row('explicit-concurrency')).toBeUndefined();
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presetOf(name))).not.toContain(fullId('explicit-concurrency'));
    }
  });

  it('[Q22] the dropped no-effect-construct is not registered, has no row and is in no preset (exceptional)', () => {
    expect(Object.keys(rules)).not.toContain('no-effect-construct');
    expect(row('no-effect-construct')).toBeUndefined();
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presetOf(name)), name).not.toContain(fullId('no-effect-construct'));
    }
  });

  it('[presets] no-conflicting-dep-names is letter R but stays backlog, so it is registered nowhere and in no preset (exceptional)', () => {
    expect(row('no-conflicting-dep-names')?.presets).toContain('recommended');
    expect(row('no-conflicting-dep-names')?.severity).toBe('error');
    expect(Object.keys(rules)).not.toContain('no-conflicting-dep-names');
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presetOf(name)), name).not.toContain(fullId('no-conflicting-dep-names'));
    }
  });

  it('[presets] the backlog rows are not registered and in no preset (exceptional)', () => {
    for (const id of BACKLOG_IDS) {
      expect(Object.keys(rules), id).not.toContain(id);
      expect(row(id)?.status, id).toBe('backlog');
      for (const name of PRESET_NAMES) {
        expect(Object.keys(presetOf(name)), `${name}: ${id}`).not.toContain(fullId(id));
      }
    }
  });

  it('[presets] explicit-return-type is registered and in no preset (PT-15)', () => {
    expect(Object.keys(rules)).toContain('explicit-return-type');
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presetOf(name)), name).not.toContain(fullId('explicit-return-type'));
    }
  });

  it('[presets] every built plugin row is registered and every registered rule has a built row', () => {
    const built = CATALOGUE.filter((r) => r.status === 'built' && r.kind !== 'borrowed').map(
      (r) => r.id,
    );
    expect(Object.keys(rules)).not.toContain('no-empty-catch');
    expect(sorted(Object.keys(rules))).toEqual(sorted(built));
    expect(built).toHaveLength(Object.keys(rules).length);
  });
});

describe('[presets] plugin prefix (user decision 2026-11-30: @better-effect/lint)', () => {
  it('[presets] rule ids use the @better-effect prefix', () => {
    expect(PLUGIN_PREFIX).toBe('@better-effect');
  });
});

const FINALLY_RULE_IDS: readonly string[] = ['no-unsafe-finally', 'no-async-promise-executor'];

function renderedRules(name: 'recommended' | 'migrate-from-effect'): Record<string, unknown> {
  const parsed: unknown = JSON.parse(renderOxlintPreset(name));
  const found = isRecord(parsed) ? parsed['rules'] : undefined;
  return isRecord(found) ? { ...found } : {};
}

function isFinallyRow(candidate: CatalogueRow | undefined): boolean {
  return (
    candidate?.kind === 'borrowed' &&
    candidate.status === 'built' &&
    candidate.needs === 'syntax' &&
    candidate.severity === 'error' &&
    candidate.presets.join() === 'recommended,strict'
  );
}

describe('[FX] recommended core rules for finally and promise executors', () => {
  it('[FX-01] recommended and strict switch on no-unsafe-finally and no-async-promise-executor, migrate-from-effect does not', () => {
    for (const id of FINALLY_RULE_IDS) {
      for (const entries of [configs.recommended, configs.strict]) {
        expect(entries[0]?.rules[id], id).toBe('error');
      }
      expect(Object.keys(configs['migrate-from-effect'][0]?.rules ?? {}), id).not.toContain(id);
    }
  });

  it('[FX-02] the oxlint recommended file and its render name both rules at error and migrate-from-effect names neither', () => {
    for (const id of FINALLY_RULE_IDS) {
      expect(oxlintJson('recommended').rules[id], id).toBe('error');
      expect(renderedRules('recommended')[id], id).toBe('error');
      expect(Object.keys(oxlintJson('migrate-from-effect').rules), id).not.toContain(id);
      expect(Object.keys(renderedRules('migrate-from-effect')), id).not.toContain(id);
    }
  });

  it('[FX-03] both rules have a built borrowed row with needs syntax and presets recommended and strict, and a note in borrowed.recommended', () => {
    for (const id of FINALLY_RULE_IDS) {
      expect(isFinallyRow(row(id)), id).toBe(true);
      const entry = borrowed.recommended.find((rule) => rule.id === id);
      expect(entry, id).toBeDefined();
      expect(entry?.note.trim() ?? '', id).not.toBe('');
    }
  });

  it('[FX-03][regression] a row that also lists migrate-from-effect does not match (invalid)', () => {
    const listed = { ...BASE_ROW, kind: 'borrowed' as const, severity: 'error' as const };
    expect(isFinallyRow({ ...listed, presets: ['recommended', 'strict'] })).toBe(true);
    expect(
      isFinallyRow({ ...listed, presets: ['recommended', 'strict', 'migrate-from-effect'] }),
    ).toBe(false);
    expect(isFinallyRow(undefined)).toBe(false);
  });
});
