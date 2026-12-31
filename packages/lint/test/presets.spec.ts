import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { causeOf } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { parseJsonText } from '../src/airlocks/project-files.ts';
import { CATALOGUE } from '../src/catalogue.ts';
import type { CatalogueRow } from '../src/catalogue/row-types.ts';
import { isRecord } from '../src/kit/ast.ts';
import { rules } from '../src/rules/index.ts';
import {
  OXLINT_PRESET_FILES,
  PLUGIN_PREFIX,
  buildPresets,
  configs,
  plugin,
  presets,
  renderOxlintPreset,
} from '../src/presets.ts';
import type { FlatConfigEntry, PresetRules } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import type { BorrowedRule } from '../src/presets/borrowed.ts';
import { PACKAGE_ROOT, PRESET_NAMES, fullId, oxlintJSON, row } from './support/preset-rows.ts';
import { sorted } from './support/preset-members.ts';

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
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '..', '..');
const PNPM_ENV_KEYS: readonly string[] = ['PATH', 'HOME'];
const OXLINT_LIST_TIMEOUT_MS = 30_000;

function borrowedIDs(): ReadonlySet<string> {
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
  host: ['eslint', 'oxlint'],
};

function expectKnownRules(name: string, entries: readonly FlatConfigEntry[]): void {
  for (const entry of entries) {
    expect(entry.plugins[PLUGIN_PREFIX], name).toBe(plugin);
    for (const id of Object.keys(entry.rules)) {
      expect(
        id.startsWith(`${PLUGIN_PREFIX}/`) || borrowedIDs().has(id) || CORE_BORROWED.has(id),
        `${name}: ${id}`,
      ).toBe(true);
    }
  }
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

function ruleIDsOf(parsed: unknown): Set<string> {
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

async function oxlintRuleIDs(run: CommandRun): Promise<RuleList> {
  if (run.error !== undefined) return failed(`could not start: ${run.error.message}`, run.error);
  if (run.signal !== null) return failed(`was stopped by signal ${run.signal}`);
  if (run.status !== 0) return failed(`exited with status ${String(run.status)}`);
  const stdout = run.stdout ?? '';
  if (stdout.trim() === '') return failed('printed nothing');
  const parsing = await Promise.resolve(parseJsonText(stdout, OXLINT_RULES_COMMAND));
  if (parsing.kind !== 'ok') return failed('did not print JSON', causeOf(parsing));
  const ids = ruleIDsOf(parsing.value);
  if (ids.size === 0) return failed('listed no rules');
  return { kind: 'ids', ids };
}

async function oxlintBuiltinIDs(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ReadonlySet<string>> {
  const list = await oxlintRuleIDs(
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
    const borrowedSet = borrowedIDs();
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
      (r) =>
        r.status === 'built' && r.needs === 'types' && r.kind !== 'borrowed' && r.engine !== 'L3',
    );
    const inRecommended = typedRows.filter((r) => r.presets.includes('recommended'));
    expect(inRecommended).toHaveLength(4);
    expect(Object.keys(presetOf('recommended-type-checked')).toSorted()).toStrictEqual(
      inRecommended.map((r) => fullId(r.id)).toSorted(),
    );
    expect(Object.keys(presetOf('strict-type-checked')).toSorted()).toStrictEqual(
      typedRows.map((r) => fullId(r.id)).toSorted(),
    );
    expect(typedRows).toHaveLength(7);
  });

  it('[presets] borrowed holds the recommended, typed and unicorn lists only: the repository rules live in the catalogue rows', () => {
    expect(Object.keys(borrowed).toSorted()).toStrictEqual(['recommended', 'typed', 'unicorn']);
  });

  it('[presets] oxlint JSON presets parse and reference only rule ids that oxlint or the plugin provides', async () => {
    const builtins = await oxlintBuiltinIDs();
    const ours = new Set(Object.keys(rules).map(fullId));
    for (const name of ['recommended', 'migrate-from-effect']) {
      const json = oxlintJSON(name);
      expect(Array.isArray(json.jsPlugins), `${name} jsPlugins`).toBe(true);
      const ruleIDs = Object.keys(json.rules);
      expect(ruleIDs.length, name).toBeGreaterThan(0);
      for (const id of ruleIDs)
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
        sorted([...(await oxlintBuiltinIDs(env))]);
      const agent = await idsIn({ ...person, AI_AGENT: '1' });
      expect(agent).toContain('no-empty');
      expect(await idsIn(person)).toStrictEqual(agent);
      expect(await idsIn({ ...person, GITHUB_ACTIONS: 'true' })).toStrictEqual(agent);
    },
    OXLINT_LIST_TIMEOUT_MS,
  );

  it('[presets] exceptional: a rule-list command that could not start, was stopped or exited non-zero is never trusted', async () => {
    const missing = spawnSync('be-no-such-command-712', [], { encoding: 'utf8' });
    expect(await oxlintRuleIDs(missing)).toStrictEqual({
      kind: 'failed',
      message:
        'oxlint --rules --format=json could not start: spawnSync be-no-such-command-712 ENOENT',
      cause: missing.error,
    });
    expect(await oxlintRuleIDs({ signal: 'SIGTERM', status: null, stdout: '' })).toMatchObject({
      kind: 'failed',
      message: 'oxlint --rules --format=json was stopped by signal SIGTERM',
    });
    const validList = '[{"scope":"eslint","value":"no-empty"}]';
    expect(await oxlintRuleIDs({ signal: null, status: 2, stdout: validList })).toMatchObject({
      kind: 'failed',
      message: 'oxlint --rules --format=json exited with status 2',
    });
  });

  it('[presets] an empty or unreadable oxlint rule list fails with a message naming the command (invalid)', async () => {
    const reading = async (stdout: string | null): Promise<RuleList> =>
      oxlintRuleIDs({ signal: null, status: 0, stdout });
    for (const stdout of [null, ' ']) {
      expect(await reading(stdout), String(stdout)).toMatchObject({
        kind: 'failed',
        message: 'oxlint --rules --format=json printed nothing',
      });
    }
    expect(await reading('| no-empty | eslint |')).toMatchObject({
      kind: 'failed',
      message: 'oxlint --rules --format=json did not print JSON',
      cause: { name: 'BorderConfigError', file: OXLINT_RULES_COMMAND },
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
      const json = oxlintJSON(name).rules;
      const typed = new Set(
        CATALOGUE.filter((candidate) => candidate.needs === 'types').map((r) => fullId(r.id)),
      );
      for (const [id, level] of Object.entries(generated)) {
        let expected: unknown = level;
        if (id === fullId('prefer-zod-mini')) expected = [level, { validator: 'zod/mini' }];
        else if (typed.has(id)) expected = undefined;
        expect(json[id], `${name}: ${id}`).toStrictEqual(expected);
      }
      expect(json[fullId('prefer-zod-mini')], `${name}: prefer-zod-mini`).toStrictEqual(
        name === 'recommended' ? ['warn', { validator: 'zod/mini' }] : undefined,
      );
    }
  });

  it('[OXP-01] OXLINT_PRESET_FILES lists strict and every shipped oxlint file equals its render', () => {
    expect(OXLINT_PRESET_FILES).toStrictEqual(['recommended', 'strict', 'migrate-from-effect']);
    const folder = path.join(PACKAGE_ROOT, 'presets/oxlint');
    expect(readdirSync(folder).toSorted()).toStrictEqual([
      'migrate-from-effect.json',
      'recommended.json',
      'strict.json',
    ]);
    for (const name of OXLINT_PRESET_FILES) {
      expect(readFileSync(path.join(folder, `${name}.json`), 'utf8'), name).toBe(
        renderOxlintPreset(name),
      );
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
    expect(Object.keys(result.recommended)).toStrictEqual([fullId('no-pipe-chains')]);
    expect(result.recommended[fullId('no-pipe-chains')]).toBe(built.severity);
    expect(result['migrate-from-effect'][fullId('migrate-gen')]).toBe('error');
    expect(JSON.stringify(result)).not.toContain('future-rule');
  });

  it('[presets] the plugin object carries meta, rules, flat configs and the borrowed lists', () => {
    expect(plugin.meta.name.length).toBeGreaterThan(0);
    expect(plugin.meta.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(Object.keys(plugin.rules).toSorted()).toStrictEqual(Object.keys(rules).toSorted());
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
      expect(shape(entries.slice(0, baseEntries.length)), name).toStrictEqual(shape(baseEntries));
    }
  });

  it('[presets] a plain tier has the rule entry and the TypeScript-only entry', () => {
    const plain = PRESET_NAMES.filter((tier) => TYPE_CHECKED_BASE[tier] === undefined);
    expect(plain).not.toHaveLength(0);
    for (const name of plain) {
      const entries = configMap[name] ?? [];
      expect(entries, name).toHaveLength(2);
      expect(entries[1]?.files, name).toStrictEqual(['**/*.ts']);
    }
  });
});

const isCatalogueRow = (value: unknown): value is CatalogueRow => isRecord(value);

function syntheticRow(id: string, presetNames: readonly string[], kind = 'enforce'): CatalogueRow {
  const candidate: unknown = {
    ...BASE_ROW,
    id,
    kind,
    presets: presetNames,
    status: 'built',
  };
  return isCatalogueRow(candidate) ? candidate : BASE_ROW;
}

type NamedPresets = Readonly<Record<string, PresetRules | undefined>>;

describe('[presets] strict, borrowed and flagged rows', () => {
  it('[presets] a letter-S row is in strict only', () => {
    const result: NamedPresets = buildPresets([syntheticRow('s-only', ['strict'])]);
    expect(Object.keys(result['strict'] ?? {})).toStrictEqual([fullId('s-only')]);
    expect(result['recommended']).toStrictEqual({});
    expect(result['migrate-from-effect']).toStrictEqual({});
  });

  it('[presets] a row naming a preset the catalogue does not know is left out of every preset', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow('i-only', ['internal']),
      syntheticRow('nope-only', ['nope']),
      syntheticRow('s-only', ['strict']),
    ]);
    expect(Object.keys(result).toSorted()).toStrictEqual([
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
    expect(Object.keys(result['strict'] ?? {})).toStrictEqual([fullId('s-only')]);
  });

  it('[presets] a borrowed row produces no @better-effect key in any preset (exceptional)', () => {
    const result: NamedPresets = buildPresets([
      syntheticRow(
        'third-party-rule',
        ['recommended', 'strict', 'recommended-type-checked'],
        'borrowed',
      ),
    ]);
    const built = Object.entries(result);
    expect(built).not.toHaveLength(0);
    for (const [name, rulesOfPreset] of built) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toStrictEqual([]);
    }
  });

  it('[presets] a flagged row (no presets) is in no preset', () => {
    const result: NamedPresets = buildPresets([syntheticRow('flagged-rule', [])]);
    const built = Object.entries(result);
    expect(built).not.toHaveLength(0);
    for (const [name, rulesOfPreset] of built) {
      expect(Object.keys(rulesOfPreset ?? {}), name).toStrictEqual([]);
    }
  });

  it('[presets] plugin.configs has no internal key and the package exports no repoConfigs', async () => {
    expect('internal' in plugin.configs).toBe(false);
    expect('internal' in presets).toBe(false);
    const loadedPresets: Readonly<Record<string, unknown>> = await import('../src/presets.ts');
    const loadedEntry: Readonly<Record<string, unknown>> = await import('../src/lint.plugin.ts');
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

describe('[presets] plugin prefix (user decision 2026-11-30: @better-effect/lint)', () => {
  it('[presets] rule ids use the @better-effect prefix', () => {
    const ids = PRESET_NAMES.flatMap((name) => Object.keys(presetOf(name)));
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(id).toMatch(/^@better-effect\/[a-z0-9-]+$/u);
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
      expect(oxlintJSON('recommended').rules[id], id).toBe('error');
      expect(renderedRules('recommended')[id], id).toBe('error');
      expect(Object.keys(oxlintJSON('migrate-from-effect').rules), id).not.toContain(id);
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
