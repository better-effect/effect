import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { runModuleStateReport } from '@better-effect/tools-lint-rules/module-state-report';
import { MODULE_STATE_SETTINGS } from './support/lint-rules-targets.ts';
import { isRecord } from '@better-effect/kernel/guards';
import { expandScope } from '../../../../lint/src/repo/scopes.ts';
import { REPO_SCOPES, repoRowOf } from '../lint-config/repo-scopes.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const RULE = 'local/no-module-state';
const KERNEL_INVOKE = 'packages/kernel/src/internal/invoke.ts';
const DEPTH_LINE = 'let depth = 0;';
const REASON_SEPARATOR = ' -- ';
const DIRECTIVE = /eslint-disable(?:-next-line|-line)?\s[^\n]*local\/no-module-state/u;
const ERROR_LEVELS: readonly unknown[] = ['error', 2];
const TIMEOUT_MS = 60_000;
const MODULE_STATE = 'local/no-module-state';
const IN_SCOPE: readonly string[] = [
  'packages/core/src/index.ts',
  KERNEL_INVOKE,
  'packages/tools/clean-room/src/index.ts',
];
const OUT_OF_SCOPE: readonly string[] = [
  'packages/core/test/unreachable.spec.ts',
  'tools/scripts/api-changeset.ts',
  'packages/lint/test/support/effective-rules.ts',
];

interface Directive {
  readonly file: string;
  readonly text: string;
  readonly next: string;
}

async function rootConfigList(): Promise<readonly unknown[]> {
  const loaded: unknown = await import(pathToFileURL(path.join(ROOT, 'eslint.config.ts')).href);
  const list: unknown = isRecord(loaded) ? loaded['default'] : undefined;
  const items: readonly unknown[] = Array.isArray(list) ? list : [];
  return items;
}

async function ruleEntryAt(file: string): Promise<unknown> {
  const configs = await rootConfigList();
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: configs.filter(isRecord).map((entry): Linter.Config => ({ ...entry })),
  });
  const calculated: unknown = await eslint.calculateConfigForFile(path.join(ROOT, file));
  const rules = isRecord(calculated) ? calculated['rules'] : undefined;
  return isRecord(rules) ? rules[RULE] : undefined;
}

function levelOf(entry: unknown): unknown {
  return Array.isArray(entry) ? entry[0] : entry;
}

function globsOf(glob: string): readonly string[] {
  const match = /^\{([^{}]+)\}(.*)$/u.exec(glob);
  const [groups, suffix] = match?.slice(1) ?? [];
  return groups === undefined || suffix === undefined
    ? [glob]
    : groups.split(',').map((group) => `${group}${suffix}`);
}

function packageSourceFolders(): readonly string[] {
  const parents = ['packages', 'packages/tools'];
  return parents.flatMap((parent) =>
    readdirSync(path.join(ROOT, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}/src`)
      .filter((folder) => existsSync(path.join(ROOT, folder))),
  );
}

function directivesIn(folder: string): readonly Directive[] {
  return readdirSync(path.join(ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .flatMap((name) => {
      const file = `${folder}/${name}`;
      const lines = readFileSync(path.join(ROOT, file), 'utf8').split('\n');
      return lines.flatMap((text, index) =>
        DIRECTIVE.test(text) ? [{ file, text, next: (lines[index + 1] ?? '').trim() }] : [],
      );
    });
}

describe('module-state at the root gate', () => {
  it(
    '[MS-01] [regression] the root ESLint config turns the rule on for package sources (valid)',
    async () => {
      const levels = await Promise.all(
        IN_SCOPE.map(async (file) => levelOf(await ruleEntryAt(file))),
      );
      expect(levels.map((level) => ERROR_LEVELS.includes(level))).toStrictEqual([true, true, true]);
    },
    TIMEOUT_MS,
  );

  it(
    '[MS-02] [regression] specs, tool scripts and test support are left alone (invalid scope)',
    async () => {
      const levels = await Promise.all(
        OUT_OF_SCOPE.map(async (file) => levelOf(await ruleEntryAt(file))),
      );
      expect(
        levels.map((level) => level === undefined || level === 'off' || level === 0),
      ).toStrictEqual([true, true, true]);
    },
    TIMEOUT_MS,
  );

  it(
    '[MS-03] the report finds nothing in the repository (valid)',
    async () => {
      const result = await runModuleStateReport({ root: ROOT, ...MODULE_STATE_SETTINGS });
      expect(result.kind).toBe('ok');
      const found =
        result.kind === 'ok'
          ? result.value.findings.map((finding) => `${finding.file}:${String(finding.line)}`)
          : [];
      expect(found).toStrictEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '[MS-04] [regression] the depth line is the only disable of the rule in package sources (valid and exceptional)',
    () => {
      const hits = packageSourceFolders().flatMap(directivesIn);
      expect(hits.map((hit) => hit.file)).toStrictEqual([KERNEL_INVOKE]);
      const [hit] = hits;
      expect(hit?.next).toBe(DEPTH_LINE);
      const reason = (hit?.text ?? '').split(REASON_SEPARATOR).slice(1).join(REASON_SEPARATOR);
      expect(reason.trim().length).toBeGreaterThan(0);
    },
    TIMEOUT_MS,
  );

  it('[MS-5750-1] the glob of the report names each folder of the rule (valid) @upstream:tools/config/lint/scopes.ts:33', () => {
    const row = repoRowOf(MODULE_STATE);
    expect(row).toBeDefined();
    const heads =
      row?.internal.flatMap((setting) => expandScope(setting.files ?? [], REPO_SCOPES)) ?? [];
    expect([...new Set(heads)]).toStrictEqual(globsOf(MODULE_STATE_SETTINGS.glob));
  });
});
