import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { causeOf } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { parseJsonText } from '../src/airlocks/project-files.ts';
import { CATALOGUE } from '../src/catalogue.ts';
import type { CatalogueRow } from '../src/catalogue/row-types.ts';
import { isRecord } from '../src/kit/ast.ts';
import { rules } from '../src/rules/index.ts';
import { PLUGIN_PREFIX, buildPresets, configs, plugin, presets } from '../src/presets.ts';
import type { FlatConfigEntry, PresetRules } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import { PACKAGE_ROOT, PRESET_NAMES, fullId, oxlintJSON, row } from './support/preset-rows.ts';
import { sorted } from './support/preset-members.ts';
import { BASE_ROW, presetOf } from './support/preset-test-rows.ts';

const TYPE_CHECKED_BASE: Readonly<Record<string, string | undefined>> = {
  'recommended-type-checked': 'recommended',
  'strict-type-checked': 'strict',
};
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
