import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { runModuleStateReport } from '../module-state-report.ts';
import { isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const RULE = 'local/no-module-state';
const KERNEL_INVOKE = 'packages/kernel/src/internal/invoke.ts';
const DEPTH_LINE = 'let depth = 0;';
const LIVE_REGISTRY = 'packages/kernel/src/internal/live-registry.ts';
const TRACKER_START = 'const tracker: ';
const REASON_SEPARATOR = ' -- ';
const DIRECTIVE = /eslint-disable(?:-next-line|-line)?\s[^\n]*local\/no-module-state/u;
const ERROR_LEVELS: readonly unknown[] = ['error', 2];
const TIMEOUT_MS = 60_000;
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

function reasonOf(hit: Directive): string {
  return hit.text.split(REASON_SEPARATOR).slice(1).join(REASON_SEPARATOR).trim();
}

describe('module-state at the root gate', () => {
  it(
    '[MS-01] the root ESLint config turns the rule on for package sources (valid)',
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
      const result = await runModuleStateReport({ root: ROOT });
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
    '[MS-04] the depth line and the live registry holder are the only disables of the rule in package sources (valid and exceptional)',
    () => {
      const hits = packageSourceFolders()
        .flatMap(directivesIn)
        .toSorted((left, right) => left.file.localeCompare(right.file));
      expect(hits.map((hit) => hit.file)).toStrictEqual([KERNEL_INVOKE, LIVE_REGISTRY]);
      const [depthHit, trackerHit] = hits;
      expect(depthHit?.next).toBe(DEPTH_LINE);
      expect(trackerHit?.next.startsWith(TRACKER_START)).toBe(true);
      expect(hits.map((hit) => reasonOf(hit).length > 0)).toStrictEqual([true, true]);
    },
    TIMEOUT_MS,
  );
});
