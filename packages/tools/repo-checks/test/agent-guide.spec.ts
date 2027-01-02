import { spawnSync } from 'node:child_process';
import { globSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GENERATED_NAMES, MAPPING } from '@better-effect/lint/internal';
import { docSampleSettingsOf } from '@better-effect/tools-doc-samples/settings';
import { assert, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { pathExists, readText } from '../../../kernel/test/support/files.ts';
import { fencedBlocks, runDocSamples } from '../../doc-samples/test/support/doc-sample-guide.ts';
import { flagValues, nxRunArgs, REPOSITORY_ROOT } from '../src/index.ts';
import { CHECK_TIMEOUT_MS, checkedModules } from './support/checked-samples.ts';

interface TaskRow {
  readonly task: string;
  readonly name: string;
  readonly packageName: string;
  readonly example: string;
}

const GUIDE_FOLDER = 'docs/agent-guide';
const GUIDE_PATH = path.join(REPOSITORY_ROOT, GUIDE_FOLDER, 'agent-guide.md');
const BANNED_WORDS = 'packages/tools/banned-words';
const SETTINGS_FILE = 'tools/config/doc-samples/doc-samples.json';
const SCOPE = '@better-effect/';
const TASK_HEADERS: readonly string[] = ['Task', 'Function', 'Package', 'Example'];
const NAME_HEADERS: readonly string[] = ['Effect', 'better-effect', 'Note'];
const DIVIDER_CELL = /^:?-+:?$/u;
const CODE_SPAN = /^`([^`]+)`$/u;
const PLACEMENT_FINDING =
  /^oxlint @better-effect\((?:airlock-at-edges|fallible-returns-result)\)$/u;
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
  return line
    .replace(/^\s*\|/u, '')
    .replace(/\|\s*$/u, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableStart(line: string, next: string): boolean {
  if (!line.includes('|') || !next.includes('|')) return false;
  return cellsOf(next).every((cell) => DIVIDER_CELL.test(cell));
}

function tableStartsIn(section: string): readonly number[] {
  const lines = section.split('\n');
  const starts: number[] = [];
  let inFence = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (/^\s*```/u.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (isTableStart(line, lines[index + 1] ?? '')) starts.push(index);
  }
  return starts;
}

function tableLinesAt(lines: readonly string[], start: number): readonly string[] {
  const found: string[] = [];
  for (const line of lines.slice(start)) {
    if (line.trim() === '') break;
    found.push(line);
  }
  return found;
}

function tableOf(heading: string, headers: readonly string[]): readonly (readonly string[])[] {
  const lines = sectionOf(heading).split('\n');
  const starts = tableStartsIn(lines.join('\n'));
  expect(starts, `tables in ${heading}`).toHaveLength(1);
  const tableLines = tableLinesAt(lines, starts[0] ?? 0);
  const [head = [], divider = [], ...rows] = tableLines.map(cellsOf);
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

function callsNameInStatement(text: string, name: string): boolean {
  const source = ts.createSourceFile('agent-guide-example.ts', text, ts.ScriptTarget.Latest, true);
  if (hasParseErrors(source) || source.statements.length !== 1) return false;
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const { expression } = node;
      if (
        (ts.isIdentifier(expression) && expression.text === name) ||
        (ts.isPropertyAccessExpression(expression) && expression.name.text === name)
      ) {
        found = true;
      }
    }
    ts.forEachChild(node, visit);
  };
  const statement = source.statements[0];
  if (statement === undefined) return false;
  visit(statement);
  return found;
}

function hasParseErrors(source: ts.SourceFile): boolean {
  const result = ts.transpileModule(source.text, {
    fileName: source.fileName,
    reportDiagnostics: true,
  });
  return (
    result.diagnostics?.some(({ category }) => category === ts.DiagnosticCategory.Error) ?? false
  );
}

function hasExport(statement: ts.Statement): boolean {
  return (
    (ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined)?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    ) ?? false
  );
}

function namedCall(statement: ts.Expression, name: string): ts.CallExpression | undefined {
  return ts.isCallExpression(statement) &&
    ts.isIdentifier(statement.expression) &&
    statement.expression.text === name
    ? statement
    : undefined;
}

function hasNamedErrorClass(source: ts.SourceFile, name: string): boolean {
  const declaration = source.statements.find(
    (statement): statement is ts.ClassDeclaration =>
      ts.isClassDeclaration(statement) && statement.name?.text === name,
  );
  const heritage = declaration?.heritageClauses?.flatMap(({ types }) => types) ?? [];
  const parent = heritage.map(({ expression }) => namedCall(expression, 'NamedError'))[0];
  const literalName = parent?.arguments[0];
  return (
    declaration !== undefined &&
    hasExport(declaration) &&
    parent !== undefined &&
    literalName !== undefined &&
    ts.isStringLiteral(literalName) &&
    literalName.text === name
  );
}

function hasExportedFailureUnion(source: ts.SourceFile): boolean {
  const union = source.statements.find(
    (statement): statement is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(statement) && statement.name.text === 'PostgresFailure',
  );
  const unionNames =
    union !== undefined && ts.isUnionTypeNode(union.type)
      ? union.type.types.map((type) =>
          ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) ? type.typeName.text : '',
        )
      : [];
  if (
    union === undefined ||
    !hasExport(union) ||
    unionNames.toSorted().join('|') !== 'DatabaseError|UniqueViolation'
  ) {
    return false;
  }
  return true;
}

function hasClassifierSignature(source: ts.SourceFile): boolean {
  const classifier = source.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === 'toPostgresFailure',
  );
  const thrown = classifier?.parameters[0];
  if (
    classifier === undefined ||
    thrown === undefined ||
    !ts.isIdentifier(thrown.name) ||
    thrown.name.text !== 'thrown' ||
    thrown.type?.kind !== ts.SyntaxKind.UnknownKeyword ||
    classifier.type?.getText(source) !== 'PostgresFailure'
  ) {
    return false;
  }
  return true;
}

function hasAirlockOptions(source: ts.SourceFile): boolean {
  const airlockCall = source.statements
    .filter(ts.isVariableStatement)
    .flatMap(({ declarationList }) => declarationList.declarations)
    .map(({ initializer }) =>
      initializer === undefined ? undefined : namedCall(initializer, 'airlock'),
    )
    .find((call) => call !== undefined);
  const options = airlockCall?.arguments[0];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) return false;
  const property = (key: string): ts.Expression | undefined => {
    const found = options.properties.find(
      (member): member is ts.PropertyAssignment =>
        ts.isPropertyAssignment(member) &&
        ((ts.isIdentifier(member.name) && member.name.text === key) ||
          (ts.isStringLiteral(member.name) && member.name.text === key)),
    );
    return found?.initializer;
  };
  const classify = property('classify');
  return (
    classify !== undefined &&
    ts.isIdentifier(classify) &&
    classify.text === 'toDatabaseFailure' &&
    property('retryOnError')?.kind === ts.SyntaxKind.FalseKeyword
  );
}

function samplesOf(text: string): readonly string[] {
  return fencedBlocks(text)
    .filter(({ info }) => info === 'ts')
    .map((block) => block.text);
}

function classifierSample(): string {
  return samplesOf(sectionOf('Airlocks'))[0] ?? '';
}

function doorSample(): string {
  return samplesOf(sectionOf('Airlocks')).at(-1) ?? '';
}

function problemsOf(code: string): readonly string[] {
  const settings = docSampleSettingsOf(SETTINGS_FILE, REPOSITORY_ROOT)?.run;
  assert(settings !== undefined, 'the doc sample settings did not load');
  const pageRoot = mkdtempSync(path.join(tmpdir(), 'agent-guide-'));
  try {
    writeFileSync(path.join(pageRoot, 'page.md'), ['```ts', code, '```', ''].join('\n'));
    const report = runDocSamples({
      pageRoot,
      workspace: REPOSITORY_ROOT,
      settings: { ...settings, pages: ['page.md'] },
    });
    expect(report.samples).toBe(1);
    return report.problems.map(({ message }) => message);
  } finally {
    rmSync(pageRoot, { recursive: true, force: true });
  }
}

function placementFindings(file: string, code: string): readonly string[] {
  const { findings } = checkedModules({ [file]: code });
  return [...new Set(findings.filter((finding) => PLACEMENT_FINDING.test(finding)))].toSorted();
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
        name === '' ||
        !PACKAGE_NAME.test(packageName) ||
        !hasWord(example, name) ||
        !callsNameInStatement(example, name),
    );
    expect(broken).toStrictEqual([]);
    expect(rows.map(({ name }) => name)).toStrictEqual(
      expect.arrayContaining(['op', 'run', 'airlock', 'retry', 'wire', 'memo', 'fakeClock']),
    );
  });

  it('[AGD-02] each example is a whole line of one of the four runnable samples', () => {
    const samples = samplesOf(guideText());
    expect(samples).toHaveLength(4);
    const lines = new Set(samples.flatMap((sample) => sample.split('\n')));
    const missing = taskRows().filter(
      ({ example, name }) => !lines.has(example) || !callsNameInStatement(example, name),
    );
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
    expect(samples).toHaveLength(2);
    const [classifier, door] = samples.map((sample) =>
      ts.createSourceFile('agent-guide-airlocks.ts', sample, ts.ScriptTarget.Latest, true),
    );
    assert(classifier !== undefined && door !== undefined, 'the section has two samples');
    expect(hasParseErrors(classifier), 'the classifier sample parses').toBe(false);
    expect(hasParseErrors(door), 'the airlock sample parses').toBe(false);
    expect(hasNamedErrorClass(classifier, 'UniqueViolation'), 'exports UniqueViolation').toBe(true);
    expect(hasNamedErrorClass(classifier, 'DatabaseError'), 'exports DatabaseError').toBe(true);
    expect(hasExportedFailureUnion(classifier), 'exports the complete PostgresFailure union').toBe(
      true,
    );
    expect(hasClassifierSignature(classifier), 'declares the typed classifier').toBe(true);
    expect(hasAirlockOptions(door), 'configures the classifier and retryOnError').toBe(true);
    expect(recipe).toContain('`src/postgres-failure.ts`');
    expect(recipe).toContain('`src/airlocks/postgres.ts`');
    expect(recipe).toMatch(/^### Outbound calls\s*$/mu);
    expect(recipe).toMatch(/^### Inbound calls\s*$/mu);
    expect(recipe).toContain('`toDatabaseFailure`');
    expect(recipe).toContain('`run(page, { db }, { signal: request.signal })`');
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
    const run = docSampleSettingsOf(SETTINGS_FILE, REPOSITORY_ROOT)?.run;
    expect(run).toBeDefined();
    const read = new Set(pagesOf(run?.pages ?? []));
    for (const glob of REQUIRED_GLOBS) {
      const pages = pagesOf([glob]);
      expect(pages, glob).not.toStrictEqual([]);
      expect(
        pages.filter((page) => !read.has(page)),
        glob,
      ).toStrictEqual([]);
    }
  });

  it(
    '[AGD-5531-1] the classifier module and the airlock file type-check and have no lint finding',
    () => {
      const checked = checkedModules({
        'postgres-failure.ts': classifierSample(),
        'airlocks/postgres.ts': doorSample(),
      });
      expect(checked).toStrictEqual({ typeErrors: '', findings: [] });
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[AGD-5531-2] [regression] the classifier reads 23505 as a unique violation and each other value as a database error',
    () => {
      const probe = [
        'const noCode = {',
        '  get code(): never {',
        "    throw new Error('no code');",
        '  },',
        '};',
        'assert.deepEqual(',
        "  [{ code: '23505' }, { code: '40001' }, '23505', null, noCode].map(",
        '    (thrown) => toPostgresFailure(thrown).name,',
        '  ),',
        "  ['UniqueViolation', 'DatabaseError', 'DatabaseError', 'DatabaseError', 'DatabaseError'],",
        ');',
      ];
      expect(problemsOf([classifierSample(), ...probe].join('\n'))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[AGD-5531-3] [regression] an abort during the driver call ends the run as aborted with its reason',
    () => {
      const probe = [
        'const stop = new AbortController();',
        'let seen: unknown;',
        'const stopped = await run(',
        '  db(async (signal) => {',
        "    stop.abort('halt');",
        '    seen = signal.reason;',
        '    signal.throwIfAborted();',
        "    return 'done';",
        '  }),',
        '  {},',
        '  { signal: stop.signal },',
        ');',
        'assert.deepEqual(',
        "  [seen, stopped.kind, stopped.kind === 'aborted' && stopped.reason],",
        "  ['halt', 'aborted', 'halt'],",
        ');',
      ];
      expect(problemsOf([doorSample(), ...probe].join('\n'))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[AGD-5531-4] a lost connection is a transient failure and the driver is called once',
    () => {
      const probe = [
        'let calls = 0;',
        'const lost = await run(',
        '  db(async () => {',
        '    calls += 1;',
        "    return Promise.reject(Object.assign(new Error('lost'), { code: '08006' }));",
        '  }),',
        ');',
        'assert.deepEqual(',
        '  [',
        "    lost.kind === 'failure' && lost.error.name,",
        "    lost.kind === 'failure' && 'transient' in lost.error && lost.error.transient,",
        '    calls,',
        '  ],',
        "  ['ConnectionFailed', true, 1],",
        ');',
      ];
      expect(problemsOf([doorSample(), ...probe].join('\n'))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[AGD-5531-5] [regression] each module in the folder of the other one breaks the rule of that folder',
    () => {
      expect([
        placementFindings('airlocks/postgres-failure.ts', classifierSample()),
        placementFindings('postgres.ts', doorSample()),
      ]).toStrictEqual([
        ['oxlint @better-effect(fallible-returns-result)'],
        ['oxlint @better-effect(airlock-at-edges)'],
      ]);
    },
    CHECK_TIMEOUT_MS,
  );
});
