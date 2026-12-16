import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, rs } from '@rstest/core';

import {
  findBanned,
  main,
  parseVocabulary,
  renderTable,
  surfaceOccurrences,
} from '../../vocabulary-check.ts';
import type { Finding, Occurrence } from '../../vocabulary-check.ts';
import { useIsolatedGit } from './git-environment.ts';
import { createFixtureRoot, removeFixtureRoots } from './lint-api-root.ts';
import type { FixturePackage } from './lint-api-root.ts';

export type Entry = Readonly<Record<string, unknown>>;

export const VOCABULARY = 'tools/scripts/vocabulary.json';
export const TABLE = 'docs/naming/vocabulary-table.md';
export const INDEX = 'packages/demo/src/index.ts';
const G4 = 'docs/architecture/arc42/G4-glossary.md';

export const RUN_OPTIONS: Entry = {
  meaning: 'the options of a run',
  name: 'RunOptions',
  banned: ['RunContext'],
  context: 'what a run receives',
  decision: 'Q59',
};
export const DURATION_NAME = 'a unit-free name (timeout, detachGrace, retryAfter, idle)';
export const DURATION: Entry = {
  meaning: 'a duration option or field',
  name: DURATION_NAME,
  banned: ['timeoutMs', 'detachGraceMs', 'retryAfterMs', 'idleMs'],
  bannedPattern: '[a-z](Ms|Millis|Milliseconds|Seconds|Secs)$',
  context: 'values are plain milliseconds',
  where: [{ kind: 'member' }, { kind: 'param' }],
  decision: 'DL-168',
};
export const MCP_ERROR: Entry = {
  meaning: 'the MCP error for an unsupported request',
  name: 'McpUnsupportedError',
  banned: ['UnsupportedError'],
  context: 'MCP is a recipe',
  where: [],
  decision: 'Q71',
};

export function entry(banned: string, where?: readonly Entry[], more: Entry = {}): Entry {
  return {
    meaning: `the meaning of ${banned}`,
    name: 'chosen',
    banned: [banned],
    context: 'a case',
    decision: 'DL-170',
    ...(where === undefined ? {} : { where }),
    ...more,
  };
}

// eslint-disable-next-line @typescript-eslint/naming-convention -- the vocabulary fixture builder keeps its one-letter name
export function V(entries: readonly Entry[], top: Entry = {}): string {
  const ids = entries.flatMap(({ decision }) =>
    typeof decision === 'string' ? decision.split(',') : [],
  );
  const decisions = Object.fromEntries(
    ids
      .map((id) => id.trim())
      .filter((id) => id !== '')
      .map((id) => [id, `decision ${id}`]),
  );
  return JSON.stringify({ version: 1, g4Table: 'pending', decisions, entries, ...top });
}

function writeFiles(root: string, files: Readonly<Record<string, string>>): void {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

function git(root: string, args: readonly string[]): void {
  const done = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  assert(done.status === 0, `git ${args.join(' ')} failed: ${done.stderr}`);
}

export function makeRoot(
  packages: Readonly<Record<string, string | FixturePackage>>,
  files: Readonly<Record<string, string>> = {},
): string {
  const root = createFixtureRoot(packages);
  writeFiles(root, files);
  git(root, ['init', '-q']);
  git(root, [
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'base',
  ]);
  git(root, ['add', '.']);
  return root;
}

export interface CheckFiles {
  readonly vocabulary: string;
  readonly table?: string;
  readonly g4?: string;
  readonly files?: Readonly<Record<string, string>>;
}

export function checkRoot(setup: CheckFiles): string {
  return makeRoot(
    { demo: 'export const ok = 1;\n' },
    {
      [VOCABULARY]: setup.vocabulary,
      [TABLE]: setup.table ?? renderTable(parseVocabulary(setup.vocabulary)),
      [G4]: setup.g4 ?? '# Glossary\n\n## Vocabulary\n',
      ...setup.files,
    },
  );
}

export interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

export async function run(root: string, args: readonly string[] = []): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const streams: readonly (readonly ['log' | 'error' | 'warn', string[]])[] = [
    ['log', out],
    ['error', err],
    ['warn', err],
  ];
  for (const [method, lines] of streams) {
    rs.spyOn(console, method).mockImplementation((...values: unknown[]) => {
      lines.push(values.join(' '));
    });
  }
  const code = await main(['--base', 'HEAD', ...args], root);
  rs.restoreAllMocks();
  return { code, out: out.join('\n'), err: err.join('\n') };
}

export function find(
  entries: readonly Entry[],
  occurrences: readonly Occurrence[],
): readonly Finding[] {
  return findBanned(parseVocabulary(V(entries)), occurrences);
}

export function inSurface(root: string, entries: readonly Entry[]): readonly Finding[] {
  return find(entries, surfaceOccurrences(root));
}

export function places(findings: readonly Finding[]): readonly string[] {
  return findings.map((found) => `${found.file}:${String(found.line)} ${found.name}`);
}

export function useVocabularyFixtures(): void {
  useIsolatedGit();
  afterEach(() => {
    rs.restoreAllMocks();
    removeFixtureRoots();
  });
}
