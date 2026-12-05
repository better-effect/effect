import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import type { CatalogueRow } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { rules } from '../src/rules/index.ts';
import { PLUGIN_PREFIX, borrowed, buildPresets, configs, plugin, presets } from '../src/presets.ts';
import type { BorrowedRule, PluginPresetName, PresetRules } from '../src/presets.ts';

const PRESET_NAMES: readonly PluginPresetName[] = [
  'recommended',
  'strict',
  'migrate-from-effect',
  'typed',
];
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
/**
 * The only variables of the parent shell that the child shells get: enough to run the pinned pnpm.
 * An allow-list, because every agent tool marks its shell with variables of its own.
 */
const PNPM_ENV_KEYS: readonly string[] = ['PATH', 'HOME'];
/** Time for the case that runs oxlint three times; the default is too tight for a slow runner. */
const OXLINT_LIST_TIMEOUT_MS = 30_000;

function fullId(id: string): string {
  return `${PLUGIN_PREFIX}/${id}`;
}

function borrowedIds(): ReadonlySet<string> {
  return new Set(borrowed.repo.map((rule) => rule.id));
}

/** Core rules the presets configure without a plugin (borrowed.recommended ids with no namespace). */
const CORE_BORROWED: ReadonlySet<string> = new Set(
  borrowed.recommended.filter((rule) => !rule.id.includes('/')).map((rule) => rule.id),
);

function row(id: string): CatalogueRow {
  const found = CATALOGUE.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no row ${id}`);
  return found;
}

function oxlintJson(name: string): {
  jsPlugins: unknown;
  rules: Record<string, unknown>;
} {
  const text = readFileSync(path.join(PACKAGE_ROOT, 'presets/oxlint', `${name}.json`), 'utf8');
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null)
    throw new Error('oxlint preset is not an object');
  const { jsPlugins, rules: ruleMap } = parsed as Record<string, unknown>;
  if (typeof ruleMap !== 'object' || ruleMap === null)
    throw new Error('oxlint preset has no rules');
  return { jsPlugins, rules: { ...ruleMap } };
}

/** The parts of a `spawnSync` result that decide whether the rule list can be trusted. */
interface CommandRun {
  readonly error?: Error | undefined;
  readonly signal: string | null;
  readonly status: number | null;
  readonly stdout: string | null;
}

const OXLINT_RULES_COMMAND = 'oxlint --rules --format=json';

function failure(reason: string, cause?: unknown): Error {
  return new Error(`${OXLINT_RULES_COMMAND} ${reason}`, { cause });
}

function trustedStdout(run: CommandRun): string {
  if (run.error !== undefined) throw failure(`could not start: ${run.error.message}`, run.error);
  if (run.signal !== null) throw failure(`was stopped by signal ${run.signal}`);
  if (run.status !== 0) throw failure(`exited with status ${String(run.status)}`);
  const stdout = run.stdout ?? '';
  if (stdout.trim() === '') throw failure('printed nothing');
  return stdout;
}

/** Rule ids as configs spell them: bare for the core `eslint` scope, `scope/value` for the rest. */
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

function oxlintRuleIds(run: CommandRun): ReadonlySet<string> {
  const stdout = trustedStdout(run);
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    throw failure('did not print JSON', error);
  }
  const ids = ruleIdsOf(parsed);
  if (ids.size === 0) throw failure('listed no rules');
  return ids;
}

function oxlintBuiltinIds(env: NodeJS.ProcessEnv = process.env): ReadonlySet<string> {
  return oxlintRuleIds(
    spawnSync('pnpm', ['oxlint', '--rules', '--format=json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env,
    }),
  );
}

function thrownBy(read: () => unknown): unknown {
  try {
    read();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('[presets] generated presets', () => {
  it('[presets] every preset member is a registered rule or a borrowed rule id; no backlog row is present', () => {
    const backlog = new Set(
      CATALOGUE.filter((candidate) => candidate.status === 'backlog').map((r) => fullId(r.id)),
    );
    const registered = new Set(Object.keys(rules).map(fullId));
    const borrowedSet = borrowedIds();
    for (const name of PRESET_NAMES) {
      for (const id of Object.keys(presets[name])) {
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
    expect(recommended[fullId('no-pipe-chains')]).toBe(row('no-pipe-chains').severity);
  });

  it('[presets] strict raises every warn to error', () => {
    const { recommended, strict } = presets;
    expect(Object.keys(recommended).length).toBeGreaterThan(0);
    // strict also holds the S rows (letter S), so it is a superset of recommended
    for (const id of Object.keys(recommended)) expect(Object.keys(strict), id).toContain(id);
    for (const [id, level] of Object.entries(recommended)) {
      expect(strict[id], id).toBe(level === 'warn' ? 'error' : level);
    }
    expect(Object.values(strict).includes('warn')).toBe(false);
  });

  it('[presets] typed contains only needs:types rows', () => {
    const typedRows = CATALOGUE.filter(
      (r) => r.status === 'built' && r.needs === 'types' && r.kind !== 'borrowed',
    );
    expect(Object.keys(presets.typed).sort()).toStrictEqual(
      typedRows.map((r) => fullId(r.id)).sort(),
    );
    expect(typedRows).toHaveLength(5);
  });

  it('[presets] borrowed.repo contains the wildcard and type-import rules with their agent notes', () => {
    const ids = borrowed.repo.map((rule) => rule.id);
    for (const id of [
      'no-restricted-syntax',
      '@typescript-eslint/consistent-type-imports',
      '@typescript-eslint/no-import-type-side-effects',
      'no-restricted-imports',
    ]) {
      expect(ids, id).toContain(id);
    }
    for (const rule of borrowed.repo) {
      expect(rule.note.trim().length, rule.id).toBeGreaterThan(0);
      expect(rule.level, rule.id).toBe('error');
    }
    const syntax = borrowed.repo.find((rule) => rule.id === 'no-restricted-syntax');
    const selectors = JSON.stringify(syntax?.options ?? []);
    for (const node of [
      'ExportAllDeclaration',
      'ImportNamespaceSpecifier',
      'TSEnumDeclaration',
      'TSModuleDeclaration',
      'TSParameterProperty',
    ]) {
      expect(selectors, node).toContain(node);
    }
    const imports = JSON.stringify(
      borrowed.repo.find((rule) => rule.id === 'no-restricted-imports')?.options ?? [],
    );
    expect(imports).toContain('effect');
    expect(imports).toContain('@effect/*');
  });

  it('[presets] oxlint JSON presets parse and reference only rule ids that oxlint or the plugin provides', () => {
    const builtins = oxlintBuiltinIds();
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
    () => {
      const person: NodeJS.ProcessEnv = Object.fromEntries(
        Object.entries(process.env).filter(([key]) => PNPM_ENV_KEYS.includes(key)),
      );
      const idsIn = (env: NodeJS.ProcessEnv): readonly string[] =>
        sorted([...oxlintBuiltinIds(env)]);
      const agent = idsIn({ ...person, AI_AGENT: '1' });
      expect(agent).toContain('no-empty');
      expect(idsIn(person)).toStrictEqual(agent);
      expect(idsIn({ ...person, GITHUB_ACTIONS: 'true' })).toStrictEqual(agent);
    },
    OXLINT_LIST_TIMEOUT_MS,
  );

  it('[presets] exceptional: a rule-list command that could not start, was stopped or exited non-zero is never trusted', () => {
    const missing = spawnSync('be-no-such-command-712', [], { encoding: 'utf8' });
    expect(() => oxlintRuleIds(missing)).toThrow(
      /^oxlint --rules --format=json could not start: spawnSync be-no-such-command-712 ENOENT$/,
    );
    expect(thrownBy(() => oxlintRuleIds(missing))).toHaveProperty('cause', missing.error);
    expect(() => oxlintRuleIds({ signal: 'SIGTERM', status: null, stdout: '' })).toThrow(
      'oxlint --rules --format=json was stopped by signal SIGTERM',
    );
    const validList = '[{"scope":"eslint","value":"no-empty"}]';
    expect(() => oxlintRuleIds({ signal: null, status: 2, stdout: validList })).toThrow(
      'oxlint --rules --format=json exited with status 2',
    );
  });

  it('[presets] an empty or unreadable oxlint rule list fails with a message naming the command (invalid)', () => {
    const reading = (stdout: string | null) => (): ReadonlySet<string> =>
      oxlintRuleIds({ signal: null, status: 0, stdout });
    for (const stdout of [null, ' ']) {
      expect(reading(stdout), String(stdout)).toThrow(
        'oxlint --rules --format=json printed nothing',
      );
    }
    const text = reading('| no-empty | eslint |');
    expect(text).toThrow('oxlint --rules --format=json did not print JSON');
    expect(thrownBy(text)).toMatchObject({ cause: { name: 'SyntaxError' } });
    for (const stdout of ['[]', '[{"scope":1}]']) {
      expect(reading(stdout), stdout).toThrow('oxlint --rules --format=json listed no rules');
    }
  });

  it('[presets] oxlint JSON presets equal the generated presets (no drift)', () => {
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      const generated: PresetRules = presets[name];
      const json = oxlintJson(name).rules;
      const typed = new Set(
        CATALOGUE.filter((candidate) => candidate.needs === 'types').map((r) => fullId(r.id)),
      );
      for (const [id, level] of Object.entries(generated)) {
        // oxlint has no type program: the rows that need one are left out of its JSON
        expect(json[id], `${name}: ${id}`).toBe(typed.has(id) ? undefined : level);
      }
    }
  });

  it('[presets] exceptional: a catalogue row naming an unknown preset fails buildPresets with a message naming the row', () => {
    const base = row('no-pipe-chains');
    const broken = {
      ...base,
      id: 'broken-row',
      presets: ['nope'],
    } as unknown as CatalogueRow;
    expect(() => buildPresets([broken])).toThrow(/broken-row/);
  });

  it('[presets] presets are generated from the rows given to buildPresets', () => {
    const built = row('no-pipe-chains');
    const migrate = row('migrate-gen');
    const backlog: CatalogueRow = {
      ...row('no-throw-in-op'),
      id: 'future-rule',
      status: 'backlog',
    };
    const result = buildPresets([built, migrate, backlog]);
    expect(Object.keys(result.recommended)).toStrictEqual([fullId('no-pipe-chains')]);
    expect(result.recommended[fullId('no-pipe-chains')]).toBe(built.severity);
    expect(result['migrate-from-effect'][fullId('migrate-gen')]).toBe('error');
    expect(JSON.stringify(result)).not.toContain('future-rule');
  });

  it('[presets] the plugin object carries meta, rules, flat configs and the borrowed lists', () => {
    expect(plugin.meta.name.length).toBeGreaterThan(0);
    expect(plugin.meta.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(Object.keys(plugin.rules).sort()).toStrictEqual(Object.keys(rules).sort());
    expect(plugin.borrowed).toBe(borrowed);
    for (const name of PRESET_NAMES) {
      const entries = configs[name];
      expect(plugin.configs[name]).toBe(entries);
      if (name === 'typed') continue;
      expect(entries, name).toHaveLength(2);
      expect(entries[1]?.files, name).toStrictEqual(['**/*.ts']);
      for (const entry of entries) {
        expect(entry.plugins[PLUGIN_PREFIX], name).toBe(plugin);
        for (const id of Object.keys(entry.rules)) {
          // Plugin rows carry the prefix; core borrowed entries (no-empty, DL-85) are config-only and have none.
          expect(
            id.startsWith(`${PLUGIN_PREFIX}/`) || borrowedIds().has(id) || CORE_BORROWED.has(id),
            id,
          ).toBe(true);
        }
      }
    }
  });
});

function syntheticRow(id: string, presetNames: readonly string[], kind = 'enforce'): CatalogueRow {
  return {
    ...row('no-pipe-chains'),
    id,
    kind,
    presets: presetNames,
    status: 'built',
  } as unknown as CatalogueRow;
}

type NamedPresets = Readonly<Record<string, PresetRules | undefined>>;

describe('[presets] strict, internal, borrowed and flagged rows', () => {
  it('[presets] a letter-S row is in strict only', () => {
    const result: NamedPresets = buildPresets([syntheticRow('s-only', ['strict'])]);
    expect(Object.keys(result['strict'] ?? {})).toStrictEqual([fullId('s-only')]);
    expect(result['recommended']).toStrictEqual({});
    expect(result['migrate-from-effect']).toStrictEqual({});
  });

  it('[presets] a letter-I row is in internal only, and internal holds every strict row', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow('i-only', ['internal']),
      syntheticRow('s-only', ['strict']),
    ]);
    expect(Object.keys(result['internal'] ?? {}).sort()).toStrictEqual(
      [fullId('i-only'), fullId('s-only')].sort(),
    );
    for (const name of ['recommended', 'strict', 'migrate-from-effect', 'typed']) {
      expect(Object.keys(result[name] ?? {}), name).not.toContain(fullId('i-only'));
    }
  });

  it('[presets] a borrowed row produces no @better-effect key in any preset (exceptional)', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow('third-party-rule', ['recommended', 'strict', 'typed'], 'borrowed'),
    ]);
    for (const [name, rulesOfPreset] of Object.entries(result)) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toStrictEqual([]);
    }
  });

  it('[presets] a flagged row (no presets) is in no preset', () => {
    const result: NamedPresets = buildPresets([syntheticRow('flagged-rule', [])]);
    for (const [name, rulesOfPreset] of Object.entries(result)) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toStrictEqual([]);
    }
  });

  it('[presets] plugin.configs has no internal key while repoConfigs.internal exists', async () => {
    expect('internal' in plugin.configs).toBe(false);
    const loaded: Readonly<Record<string, unknown>> = await import('../src/presets.ts');
    const repoConfigs = loaded['repoConfigs'] as
      | Readonly<
          Record<
            string,
            readonly {
              readonly plugins: Readonly<Record<string, unknown>>;
              readonly rules: Readonly<Record<string, unknown>>;
            }[]
          >
        >
      | undefined;
    expect(repoConfigs).toBeDefined();
    const entries = repoConfigs?.['internal'] ?? [];
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect(entry.plugins[PLUGIN_PREFIX]).toBe(plugin);
    const id = `${PLUGIN_PREFIX}/no-magic-option-values`;
    expect(entries.map((entry) => entry.rules[id]).findLast((level) => level !== undefined)).toBe(
      'error',
    );
  });
});

describe('[presets] borrowed lists', () => {
  const lists: Readonly<Record<string, readonly BorrowedRule[] | undefined>> = {
    ...borrowed,
  };

  it('[presets] borrowed.typed holds the two typescript-eslint promise rules with their options', () => {
    const typed = lists['typed'] ?? [];
    const floating = typed.find((rule) => rule.id === '@typescript-eslint/no-floating-promises');
    expect(floating?.options).toStrictEqual([{ ignoreVoid: false, ignoreIIFE: false }]);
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
  'no-nonexhaustive-switch',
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
  it('[presets] recommended holds exactly the listed rules (51) with the listed warnings', () => {
    expect(RECOMMENDED_IDS).toHaveLength(51);
    expect(plainIds(presets.recommended)).toStrictEqual(sorted(RECOMMENDED_IDS));
    for (const id of RECOMMENDED_IDS) {
      expect(presets.recommended[fullId(id)], id).toBe(
        RECOMMENDED_WARN.includes(id) ? 'warn' : 'error',
      );
    }
  });

  it('[presets] strict holds recommended plus the six strict rows, all at error', () => {
    expect(plainIds(presets.strict)).toStrictEqual(sorted([...RECOMMENDED_IDS, ...STRICT_EXTRA]));
    expect(Object.keys(presets.strict)).toHaveLength(57);
    expect(new Set(Object.values(presets.strict))).toStrictEqual(new Set(['error']));
  });

  it('[presets] migrate-from-effect holds recommended plus race-semantics, no-effect-import and the 16 migrate rules', () => {
    expect(MIGRATE_EXTRA).toHaveLength(18);
    expect(plainIds(presets['migrate-from-effect'])).toStrictEqual(
      sorted([...RECOMMENDED_IDS, ...MIGRATE_EXTRA]),
    );
    expect(Object.keys(presets['migrate-from-effect'])).toHaveLength(69);
    expect(new Set(Object.values(presets['migrate-from-effect']))).toStrictEqual(
      new Set(['error']),
    );
  });

  it('[presets] typed holds exactly the five needs-types rows', () => {
    expect(plainIds(presets.typed)).toStrictEqual(sorted(TYPES_ROWS));
  });

  it('[presets] internal holds strict plus core-mcwa-only, no-top-level-await, no-runtime-sniffing, kernel-boundary, airlock-at-edges, no-magic-option-values and no-weakmap-side-table (64), all at error', () => {
    expect(plainIds(presets.internal)).toStrictEqual(
      sorted([...RECOMMENDED_IDS, ...STRICT_EXTRA, ...INTERNAL_EXTRA]),
    );
    expect(Object.keys(presets.internal)).toHaveLength(64);
    expect(new Set(Object.values(presets.internal))).toStrictEqual(new Set(['error']));
  });

  it('[presets] the oxlint JSON presets hold the preset minus the needs-types rows, with the preset levels', () => {
    const cases: readonly (readonly [PluginPresetName, readonly string[]])[] = [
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
      ).toStrictEqual(expected);
      // The core borrowed entry is written next to the plugin rows, with its options (DL-85).
      expect(json['no-empty'], name).toStrictEqual(['error', { allowEmptyCatch: false }]);
      for (const id of expected)
        expect(json[fullId(id)], `${name}: ${id}`).toBe(presets[name][fullId(id)]);
    }
    // 48 and 66 plugin rows, plus the core borrowed entries (no-empty in both; no-eval and
    // no-new-func in recommended only) and typescript/consistent-type-imports in both (52 and 68).
    expect(Object.keys(oxlintJson('recommended').rules)).toHaveLength(52);
    expect(Object.keys(oxlintJson('migrate-from-effect').rules)).toHaveLength(68);
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(oxlintJson(name).rules['typescript/consistent-type-imports'], name).toStrictEqual([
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
    expect(row('race-semantics').status).toBe('built');
    expect(Object.keys(rules)).toContain('race-semantics');
    expect(presets['migrate-from-effect'][fullId('race-semantics')]).toBe('error');
    for (const name of ['recommended', 'strict', 'typed', 'internal'] as const) {
      expect(Object.keys(presets[name]), name).not.toContain(fullId('race-semantics'));
    }
  });

  it('[presets] no-unused-deps is registered, built, and in recommended (warn), strict and migrate-from-effect', () => {
    expect(row('no-unused-deps').status).toBe('built');
    expect(Object.keys(rules)).toContain('no-unused-deps');
    expect(presets.recommended[fullId('no-unused-deps')]).toBe('warn');
    expect(presets.strict[fullId('no-unused-deps')]).toBe('error');
    expect(presets['migrate-from-effect'][fullId('no-unused-deps')]).toBe('error');
    expect(Object.keys(presets.typed)).not.toContain(fullId('no-unused-deps'));
  });

  it('[presets] no built plugin row is left out of every preset except explicit-return-type (PT-15) and the flagged no-comments (until #1158)', () => {
    const inSome = new Set(
      [...PRESET_NAMES, 'internal' as const].flatMap((name) => Object.keys(presets[name])),
    );
    const left = CATALOGUE.filter(
      (r) => r.status === 'built' && r.kind !== 'borrowed' && !inSome.has(fullId(r.id)),
    ).map((r) => r.id);
    expect(left).toStrictEqual(['explicit-return-type', 'no-comments']);
  });

  it('[NC-17][regression] no-comments is in no generated preset and in neither oxlint JSON preset', () => {
    for (const name of [...PRESET_NAMES, 'internal' as const]) {
      expect(Object.keys(presets[name]), name).not.toContain(fullId('no-comments'));
    }
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(Object.keys(oxlintJson(name).rules), name).not.toContain(fullId('no-comments'));
    }
  });

  it('[presets] the dropped explicit-concurrency (DL-59) is not registered and in no preset (exceptional)', () => {
    expect(Object.keys(rules)).not.toContain('explicit-concurrency');
    expect(() => row('explicit-concurrency')).toThrow();
    for (const name of [...PRESET_NAMES, 'internal'] as const) {
      expect(Object.keys(presets[name])).not.toContain(fullId('explicit-concurrency'));
    }
  });

  it('[Q22] the dropped no-effect-construct is not registered, has no row and is in no preset (exceptional)', () => {
    expect(Object.keys(rules)).not.toContain('no-effect-construct');
    expect(() => row('no-effect-construct')).toThrow(/no-effect-construct/);
    for (const name of [...PRESET_NAMES, 'internal'] as const) {
      expect(Object.keys(presets[name]), name).not.toContain(fullId('no-effect-construct'));
    }
  });

  it('[presets] no-conflicting-dep-names is letter R but stays backlog, so it is registered nowhere and in no preset (exceptional)', () => {
    expect(row('no-conflicting-dep-names').presets).toContain('recommended');
    expect(row('no-conflicting-dep-names').severity).toBe('error');
    expect(Object.keys(rules)).not.toContain('no-conflicting-dep-names');
    for (const name of [...PRESET_NAMES, 'internal'] as const) {
      expect(Object.keys(presets[name]), name).not.toContain(fullId('no-conflicting-dep-names'));
    }
  });

  it('[presets] the backlog rows are not registered and in no preset (exceptional)', () => {
    for (const id of BACKLOG_IDS) {
      expect(Object.keys(rules), id).not.toContain(id);
      expect(row(id).status, id).toBe('backlog');
      for (const name of [...PRESET_NAMES, 'internal'] as const) {
        expect(Object.keys(presets[name]), `${name}: ${id}`).not.toContain(fullId(id));
      }
    }
  });

  it('[presets] explicit-return-type is registered and in no preset (PT-15)', () => {
    expect(Object.keys(rules)).toContain('explicit-return-type');
    for (const name of [...PRESET_NAMES, 'internal'] as const) {
      expect(Object.keys(presets[name]), name).not.toContain(fullId('explicit-return-type'));
    }
  });

  it('[presets] every built plugin row is registered and every registered rule has a built row', () => {
    const built = CATALOGUE.filter((r) => r.status === 'built' && r.kind !== 'borrowed').map(
      (r) => r.id,
    );
    // The removed rule `no-empty-catch` has no stand-in (Q23) and is not in `rules`.
    expect(Object.keys(rules)).not.toContain('no-empty-catch');
    expect(sorted(Object.keys(rules))).toStrictEqual(sorted(built));
    expect(built).toHaveLength(Object.keys(rules).length);
  });
});

describe('[presets] plugin prefix (user decision 2026-11-30: @better-effect/lint)', () => {
  it('[presets] rule ids use the @better-effect prefix', () => {
    expect(PLUGIN_PREFIX).toBe('@better-effect');
  });
});
