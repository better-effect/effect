import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import path from 'node:path';
import { GENERATED_NAMES, MAPPING } from '@better-effect/lint/internal';
import { describe, expect, it } from '@rstest/core';
import { pathExists, readText } from '../../../kernel/test/support/files.ts';
import { fencedBlocks } from '../../../../tools/scripts/doc-sample-blocks.ts';
import { SAMPLE_PAGE_GLOBS } from '../../../../tools/scripts/doc-sample-model.ts';
import { flagValues, nxRunArgs, REPOSITORY_ROOT } from '../src/index.ts';

interface TaskRow {
  readonly task: string;
  readonly name: string;
  readonly packageName: string;
  readonly example: string;
}

const GUIDE_FOLDER = 'docs/agent-guide';
const GUIDE_PATH = path.join(REPOSITORY_ROOT, GUIDE_FOLDER, 'agent-guide.md');
const BANNED_WORDS = 'packages/tools/banned-words';
const SCOPE = '@better-effect/';
const TASK_HEADERS: readonly string[] = ['Task', 'Function', 'Package', 'Example'];
const NAME_HEADERS: readonly string[] = ['Effect', 'better-effect', 'Note'];
const DIVIDER_CELL = /^:?-+:?$/u;
const CODE_SPAN = /^`([^`]+)`$/u;
const PACKAGE_NAME = /^@better-effect\/[a-z-]+$/u;
const REPORT_EXPORT = /^export (?:\{ (\w+) \}|(?:function|class|const) (\w+))/gmu;
const REQUIRED_GLOBS: readonly string[] = [
  'docs/agent-guide/*.md',
  'packages/*/docs/*.md',
  'docs/recipes/**/*.md',
];
const NON_GOALS: readonly string[] = [
  'fiber runtime',
  'preemption',
  'generators',
  '`pipe`',
  'schema system',
  'HTTP stack',
  'SQL client',
  'logger',
  'tracer',
  'Packages that depend on a particular outside library',
  'compiler plugin',
  'fork',
  '`runSync`',
  'CommonJS',
];

function guideText(): string {
  return pathExists(GUIDE_PATH) ? readText(GUIDE_PATH).replaceAll('\r\n', '\n') : '';
}

function sectionOf(heading: string): string {
  const sections = guideText().split(/^## /mu).slice(1);
  const found = sections.filter((section) => section.split('\n', 1)[0] === heading);
  expect(found, `sections with the heading ${heading}`).toHaveLength(1);
  return (found[0] ?? '').slice(heading.length).trim();
}

function cellsOf(line: string): readonly string[] {
  if (!line.startsWith('|') || !line.endsWith('|')) return [line];
  return line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());
}

function tableOf(heading: string, headers: readonly string[]): readonly (readonly string[])[] {
  const paragraphs = sectionOf(heading).split(/\n{2,}/u);
  const table = paragraphs[0] ?? '';
  expect(paragraphs.filter((paragraph) => paragraph.startsWith('|'))).toStrictEqual([table]);
  const [head = [], divider = [], ...rows] = table.split('\n').map(cellsOf);
  expect(head).toStrictEqual(headers);
  expect(divider).toHaveLength(headers.length);
  expect(divider.filter((cell) => !DIVIDER_CELL.test(cell))).toStrictEqual([]);
  expect(rows.length).toBeGreaterThan(0);
  const broken = rows.filter((cells) => cells.length !== headers.length || cells.includes(''));
  expect(broken, `broken rows of ${heading}`).toStrictEqual([]);
  return rows;
}

function codeOf(cell: string): string {
  return CODE_SPAN.exec(cell)?.[1] ?? '';
}

function hasWord(text: string, word: string): boolean {
  return text.split(/[^\w$]+/u).includes(word);
}

function taskRows(): readonly TaskRow[] {
  return tableOf('Tasks', TASK_HEADERS).map(([task = '', ...cells]) => {
    const [name = '', packageName = '', example = ''] = cells.map(codeOf);
    return { task, name, packageName, example };
  });
}

function samplesOf(text: string): readonly string[] {
  return fencedBlocks(text)
    .filter(({ info }) => info === 'ts')
    .map((block) => block.text);
}

function exportsOf(packageName: string): readonly string[] {
  const folder = packageName.slice(SCOPE.length);
  const report = path.join(REPOSITORY_ROOT, 'packages', folder, 'etc', `${folder}.api.md`);
  return Array.from(
    readText(report).matchAll(REPORT_EXPORT),
    ([, listed, declared]) => listed ?? declared ?? '',
  );
}

function plainText(text: string): string {
  return text.replaceAll('`', '').replaceAll(' | ', ' or ').replaceAll('; ', '. ').toLowerCase();
}

function agreesWithMapping(key: string, replacement: string): boolean {
  const entry = MAPPING.find((candidate) => candidate.key === key);
  if (entry === undefined) return false;
  const names = entry.introduces.filter(
    (name) => !GENERATED_NAMES.some((generated) => generated.name === name),
  );
  return names.length === 0
    ? plainText(replacement) === plainText(entry.replacement)
    : names.some((name) => hasWord(replacement, name));
}

function pagesOf(globs: readonly string[]): readonly string[] {
  return globSync([...globs], { cwd: REPOSITORY_ROOT });
}

describe('the agent guide', () => {
  it('[AGD-01] each task has one row with a function, its package and an example that uses the function', () => {
    const rows = taskRows();
    const tasks = rows.map(({ task }) => task);
    expect(tasks).toStrictEqual([...new Set(tasks)]);
    const broken = rows.filter(
      ({ name, packageName, example }) =>
        name === '' || !PACKAGE_NAME.test(packageName) || !hasWord(example, name),
    );
    expect(broken).toStrictEqual([]);
    expect(rows.map(({ name }) => name)).toStrictEqual(
      expect.arrayContaining(['op', 'run', 'airlock', 'retry', 'wire', 'memo', 'fakeClock']),
    );
  });

  it('[AGD-02] each example is a whole line of one of the three runnable samples', () => {
    const samples = samplesOf(guideText());
    expect(samples).toHaveLength(3);
    const lines = new Set(samples.flatMap((sample) => sample.split('\n')));
    const missing = taskRows().filter(({ example }) => !lines.has(example));
    expect(missing).toStrictEqual([]);
  });

  it('[AGD-03] the API report of the package exports each function of the task table', () => {
    const missing = taskRows().filter(
      ({ name, packageName }) => !exportsOf(packageName).includes(name),
    );
    expect(missing).toStrictEqual([]);
  });

  it('[AGD-04] each Effect name occurs once and its replacement agrees with the migration mapping', () => {
    const rows = tableOf('Effect names', NAME_HEADERS).map(([key = '', replacement = '']) => ({
      key: codeOf(key),
      replacement,
    }));
    const keys = rows.map(({ key }) => key);
    expect(keys).toStrictEqual([...new Set(keys)]);
    expect(
      rows.filter(({ key, replacement }) => !agreesWithMapping(key, replacement)),
    ).toStrictEqual([]);
    expect(keys).toStrictEqual(
      expect.arrayContaining([
        'Effect.gen',
        'Effect.race',
        'Effect.tryPromise',
        'Data.TaggedError',
      ]),
    );
  });

  it('[AGD-05] the banned-words target reads the folder of the guide and finds nothing', () => {
    expect(guideText()).not.toBe('');
    const args = nxRunArgs(BANNED_WORDS);
    expect(flagValues(args, '--docs')).toContain(GUIDE_FOLDER);
    const main = path.join(REPOSITORY_ROOT, BANNED_WORDS, 'src/main.ts');
    const child = spawnSync(
      process.execPath,
      ['--conditions=@better-effect/source', main, ...args, '--json'],
      { cwd: REPOSITORY_ROOT, encoding: 'utf8' },
    );
    expect(child.status, child.stderr).toBe(0);
    const findings: unknown = JSON.parse(child.stdout);
    expect(findings).toStrictEqual([]);
  });

  it('[AGD-06] the airlock recipe has a typed classifier, both directions and the wording rules', () => {
    const recipe = sectionOf('Airlocks');
    const samples = samplesOf(recipe);
    expect(samples).toHaveLength(1);
    for (const text of [
      "export class UniqueViolation extends NamedError('UniqueViolation')",
      "export class DatabaseError extends NamedError('DatabaseError')",
      'export type PostgresFailure = UniqueViolation | DatabaseError;',
      'function toPostgresFailure(thrown: unknown): PostgresFailure {',
      'airlock({ classify: toPostgresFailure, retryOnError: false })',
    ]) {
      expect(samples[0]).toContain(text);
    }
    for (const text of [
      '### Outbound calls',
      '### Inbound calls',
      '`toDatabaseFailure`',
      '`run(page, { db }, { signal: request.signal })`',
    ]) {
      expect(recipe).toContain(text);
    }
    const wording = sectionOf('Wording rules');
    for (const text of ['outbound airlock', 'inbound airlock', 'bare noun', 'Unix epoch']) {
      expect(wording).toContain(text);
    }
  });

  it('[AGD-07] the guide lists each thing that an agent must not add', () => {
    const section = sectionOf('Do not add');
    expect(NON_GOALS.filter((text) => !section.includes(text))).toStrictEqual([]);
  });

  it('[AGD-08] [regression] the sample gate reads each guide, package and recipe page', () => {
    const read = new Set(pagesOf(SAMPLE_PAGE_GLOBS));
    for (const glob of REQUIRED_GLOBS) {
      const pages = pagesOf([glob]);
      expect(pages, glob).not.toStrictEqual([]);
      expect(
        pages.filter((page) => !read.has(page)),
        glob,
      ).toStrictEqual([]);
    }
  });
});
