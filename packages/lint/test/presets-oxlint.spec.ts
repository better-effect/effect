import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import type { PresetName } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { rules } from '../src/rules/index.ts';
import { PLUGIN_PREFIX, presets } from '../src/presets.ts';
import type { PresetRules } from '../src/presets.ts';
import {
  MIGRATE_EXTRA,
  RECOMMENDED_IDS,
  RECOMMENDED_NOT_MIGRATE,
  TYPES_ROWS,
  sorted,
} from './support/preset-members.ts';
import { PACKAGE_ROOT, PRESET_NAMES, fullId, oxlintJson } from './support/preset-rows.ts';

const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const PNPM_ENV_KEYS: readonly string[] = ['PATH', 'HOME'];
const OXLINT_LIST_TIMEOUT_MS = 30_000;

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
      expect(await idsIn(person)).toStrictEqual(agent);
      expect(await idsIn({ ...person, GITHUB_ACTIONS: 'true' })).toStrictEqual(agent);
    },
    OXLINT_LIST_TIMEOUT_MS,
  );

  it('[presets] exceptional: a rule-list command that could not start, was stopped or exited non-zero is never trusted', async () => {
    const missing = spawnSync('be-no-such-command-712', [], { encoding: 'utf8' });
    expect(await oxlintRuleIds(missing)).toStrictEqual({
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
      const generated: PresetRules = presets[name];
      const json = oxlintJson(name).rules;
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
});

describe('[presets] literal member lists (T-990 drift test)', () => {
  it('[presets] the oxlint JSON presets hold the preset minus the needs-types rows, with the preset levels', () => {
    const cases: readonly (readonly [PresetName, readonly string[]])[] = [
      ['recommended', RECOMMENDED_IDS],
      [
        'migrate-from-effect',
        [
          ...RECOMMENDED_IDS.filter((id) => !RECOMMENDED_NOT_MIGRATE.includes(id)),
          ...MIGRATE_EXTRA,
        ],
      ],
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
      expect(json['no-empty'], name).toStrictEqual(['error', { allowEmptyCatch: false }]);
      for (const id of expected) {
        const entry = json[fullId(id)];
        if (id === 'prefer-zod-mini') {
          expect(entry, `${name}: ${id}`).toStrictEqual([
            presets[name][fullId(id)],
            { validator: 'zod/mini' },
          ]);
        } else {
          expect(entry, `${name}: ${id}`).toBe(presets[name][fullId(id)]);
        }
      }
    }
    expect(Object.keys(oxlintJson('recommended').rules)).toHaveLength(63);
    expect(Object.keys(oxlintJson('migrate-from-effect').rules)).toHaveLength(75);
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

  it('[NC-17][regression] no-comments is in no generated preset and in neither oxlint JSON preset', () => {
    const presetMap: Readonly<Record<string, PresetRules | undefined>> = presets;
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presetMap[name] ?? {}), name).not.toContain(fullId('no-comments'));
    }
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(Object.keys(oxlintJson(name).rules), name).not.toContain(fullId('no-comments'));
    }
  });

  it('[SL-20][regression] see-link-resolves is in no generated preset and in neither oxlint JSON preset', () => {
    for (const name of PRESET_NAMES) {
      expect(Object.keys(presets[name]), name).not.toContain(fullId('see-link-resolves'));
    }
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(Object.keys(oxlintJson(name).rules), name).not.toContain(fullId('see-link-resolves'));
    }
  });
});
