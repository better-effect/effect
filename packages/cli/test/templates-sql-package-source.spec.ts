import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { checkAirlockTemplates } from '../src/check/airlock-templates.ts';
import { generateModules } from '../src/generate.ts';
import { sqlTemplate } from '../src/templates/sql.ts';
import type { ImportExtension, ImportStyle, ProjectInfo } from '../src/types.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  PACKAGES_DIR,
  PIPELINE_TEST_TIMEOUT_MS,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import { EXTENSIONS, FAILURES_ID, IMPORT_STYLES } from './support/templates-sql-cases.ts';

const PACKAGE_DIR = join(PACKAGES_DIR, 'sql-pg');
const SOURCE_FILES: readonly string[] = readdirSync(join(PACKAGE_DIR, 'src/airlock'))
  .filter((file) => file.endsWith('.ts'))
  .toSorted();
const MAX_COLUMNS = 100;
const IMPORT_LINE =
  /^import (?:type )?\{ [^{}]+ \} from '(?:@better-effect\/core|\.\/[\w-]+\.ts)';$/u;
const DOC_BLOCK = /^\/\*\* (.+) @see https:\/\/better-effect\.dev\/api\/sql-pg\/(\w+) \*\/$/gmu;

const PUBLIC_NAMES: readonly string[] = [
  'ClassifyOptions',
  'CommitOutcomeUnknown',
  'ConnectionFailed',
  'ConstraintFields',
  'ConstraintKind',
  'ConstraintViolation',
  'ConstraintViolationFields',
  'DatabaseError',
  'DatabaseFailure',
  'DatabaseFailureFields',
  'DatabaseFailureJSON',
  'DatabaseTimeout',
  'Deadlock',
  'SerializationFailure',
  'UniqueViolation',
  'toDatabaseFailure',
];

const CORE_IMPORTS: Readonly<Record<ImportStyle, string>> = {
  packages: "import { NamedError, settleSync } from '@better-effect/core';",
  kit: "import { NamedError, settleSync } from '@better-effect/kit/core';",
};

const LINKED_PACKAGE: Readonly<Record<ImportStyle, string>> = {
  packages: 'core',
  kit: 'kit',
};

const PROBE = [
  "import { toDatabaseFailure } from './airlocks/sql-failures.ts';",
  "const failure = toDatabaseFailure({ code: '23505' });",
  'process.stdout.write(failure.name);',
].join('\n');

interface Generated {
  readonly label: string;
  readonly importStyle: ImportStyle;
  readonly text: string;
}

interface DocBlock {
  readonly name: string;
  readonly summary: string;
}

const readSource = (file: string): string =>
  readFileSync(join(PACKAGE_DIR, 'src/airlock', file), 'utf8');

const importLinesOf = (text: string): readonly string[] =>
  text.split('\n').filter((line) => line.startsWith('import '));

function generatedTexts(): readonly Generated[] {
  return IMPORT_STYLES.flatMap((importStyle) =>
    EXTENSIONS.map((extension) => ({
      label: `${importStyle} with the extension "${extension}"`,
      importStyle,
      text: sqlTemplate('sql-failures').text({ importStyle, extension }),
    })),
  );
}

function packageVersion(): string {
  const manifest: unknown = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8'));
  return typeof manifest === 'object' &&
    manifest !== null &&
    'version' in manifest &&
    typeof manifest.version === 'string'
    ? manifest.version
    : unreachable('packages/sql-pg/package.json has no version');
}

async function textWithLineEnd(lineEnding: '\n' | '\r\n'): Promise<string> {
  const dir = await makeProject({
    'package.json': '{"type":"module"}',
    'src/templates/sql-failures.ts': readFileSync(
      join(PACKAGES_DIR, 'src/templates/sql-failures.ts'),
      'utf8',
    ),
    'src/types.ts': readFileSync(join(PACKAGES_DIR, 'src/types.ts'), 'utf8'),
    'src/airlocks/package-text.ts': readFileSync(
      join(PACKAGES_DIR, 'src/airlocks/package-text.ts'),
      'utf8',
    ),
    'node_modules/@better-effect/sql-pg/package.json': JSON.stringify({
      name: '@better-effect/sql-pg',
      version: packageVersion(),
    }),
    ...Object.fromEntries(
      SOURCE_FILES.map((file) => [
        `node_modules/@better-effect/sql-pg/src/airlock/${file}`,
        readSource(file).replaceAll(/\r?\n/gu, lineEnding),
      ]),
    ),
    'probe.ts': [
      "import { sqlFailuresText } from './src/templates/sql-failures.ts';",
      "process.stdout.write(sqlFailuresText({ importStyle: 'packages', extension: '.ts' }));",
    ].join('\n'),
  });
  await linkWorkspace(dir, ['core', 'kernel']);
  const ran = await realPorts.exec.run(
    process.execPath,
    ['--conditions=@better-effect/source', 'probe.ts'],
    dir,
  );
  expect({ code: ran.code, stderr: ran.stderr }).toStrictEqual({ code: 0, stderr: '' });
  return ran.stdout;
}

function docBlocks(): readonly DocBlock[] {
  return SOURCE_FILES.flatMap((file) =>
    [...readSource(file).matchAll(DOC_BLOCK)].map((match) => ({
      name: match[2] ?? '',
      summary: match[1] ?? '',
    })),
  );
}

function declarationsOf(name: string, text: string): number {
  const declaration = new RegExp(`^export (?:class|function|interface|type) ${name}\\b`, 'gmu');
  return [...text.matchAll(declaration)].length;
}

interface Written {
  readonly project: ProjectInfo;
  readonly text: string;
}

async function writtenFailures(
  importStyle: ImportStyle,
  extension: ImportExtension,
): Promise<Written> {
  const dir = await makeProject({
    'package.json': '{"type":"module"}',
    'src/a.ts': `import { toDatabaseFailure } from '../airlocks/sql-failures${extension}';\nexport const used = toDatabaseFailure;\n`,
  });
  const project = await projectInfo(dir, { importStyle, extension });
  await generateModules(project, ['src/a.ts'], realPorts);
  return { project, text: await readFileText(dir, FAILURES_ID) };
}

async function driftOf(project: ProjectInfo): Promise<readonly string[]> {
  const found = await valueOfOp(checkAirlockTemplates(project, realPorts));
  return found.map(({ file }) => file);
}

afterAll(cleanupProjects);

describe('cli/templates-sql-package-source', () => {
  for (const file of SOURCE_FILES) {
    it(`[SQF-01] [regression] each import of ${file} is one short line from core or ./failures.ts`, () => {
      const lines = importLinesOf(readSource(file));
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).toMatch(IMPORT_LINE);
        expect(line.length, line).toBeLessThanOrEqual(MAX_COLUMNS);
      }
    });
  }

  it('[SQF-02] [regression] the generated text declares each of the sixteen public names once', () => {
    const texts = generatedTexts();
    expect(texts).not.toHaveLength(0);
    for (const { label, text } of texts) {
      for (const name of PUBLIC_NAMES) {
        expect(declarationsOf(name, text), `${name} in ${label}`).toBe(1);
      }
    }
  });

  it('[SQF-948-1] [regression] the generated text exports exactly the sixteen public names', () => {
    const texts = generatedTexts();
    expect(texts).not.toHaveLength(0);
    for (const { label, text } of texts) {
      const names = [
        ...text.matchAll(/^export (?:class|function|interface|type) ([A-Za-z0-9_]+)/gmu),
      ]
        .map((match) => match[1] ?? '')
        .toSorted();
      expect(names, label).toStrictEqual(PUBLIC_NAMES.toSorted());
    }
  });

  it('[SQF-948-2-1] [regression] package sources with LF produce the generated template text', async () => {
    expect(await textWithLineEnd('\n')).toBe(
      sqlTemplate('sql-failures').text({ importStyle: 'packages', extension: '.ts' }),
    );
  });

  it('[SQF-948-2-2] package sources with CRLF produce the same generated text with LF endings', async () => {
    expect(await textWithLineEnd('\r\n')).toBe(
      sqlTemplate('sql-failures').text({ importStyle: 'packages', extension: '.ts' }),
    );
  });

  it('[SQF-03] [regression] the generated text imports neither the package nor a relative file', () => {
    const texts = generatedTexts();
    expect(texts).not.toHaveLength(0);
    for (const { label, text } of texts) {
      for (const line of importLinesOf(text)) {
        expect(line, label).not.toContain('@better-effect/sql-pg');
        expect(line, label).not.toMatch(/from '\.{1,2}\//u);
      }
    }
  });

  it('[SQF-04] [regression] the first line names the package and its version', () => {
    const line = `// Generated by better-effect upgrade from @better-effect/sql-pg ${packageVersion()}. You own this file.`;
    const texts = generatedTexts();
    expect(texts).not.toHaveLength(0);
    for (const { label, text } of texts) {
      expect(text.split('\n')[0], label).toBe(line);
    }
  });

  it('[SQF-05] the second line is the one import of the generated text, from core or the kit', () => {
    const texts = generatedTexts();
    expect(texts).not.toHaveLength(0);
    for (const { label, importStyle, text } of texts) {
      expect(text.split('\n')[1], label).toBe(CORE_IMPORTS[importStyle]);
      expect(importLinesOf(text), label).toStrictEqual([CORE_IMPORTS[importStyle]]);
    }
  });

  it('[SQF-06] [regression] each public name has one doc block with the link to its own page', () => {
    const names = docBlocks().map((block) => block.name);
    expect(names.toSorted()).toStrictEqual(PUBLIC_NAMES.toSorted());
  });

  it('[SQF-07] [regression] the generated text keeps each doc summary and holds no @see link', () => {
    const blocks = docBlocks();
    expect(blocks).toHaveLength(PUBLIC_NAMES.length);
    for (const { label, text } of generatedTexts()) {
      expect(text, label).not.toContain('@see');
      for (const { name, summary } of blocks) {
        expect(text, `${name} in ${label}`).toContain(`/** ${summary} */`);
      }
    }
  });
});

describe('cli/templates-sql-package-source: the written file', () => {
  for (const importStyle of IMPORT_STYLES) {
    const mark = importStyle === 'packages' ? ' [regression]' : '';
    for (const extension of EXTENSIONS) {
      const label = `${importStyle} with the extension "${extension}"`;

      it(`[SQF-08]${mark} the file names the CLI template, then the package, then has the one import: ${label}`, async () => {
        const { text } = await writtenFailures(importStyle, extension);
        expect(text.split('\n').slice(0, 3)).toStrictEqual([
          `// better-effect template ${FAILURES_ID} ${CLI_VERSION}`,
          `// Generated by better-effect upgrade from @better-effect/sql-pg ${packageVersion()}. You own this file.`,
          CORE_IMPORTS[importStyle],
        ]);
        expect(importLinesOf(text)).toStrictEqual([CORE_IMPORTS[importStyle]]);
      });

      it(
        `[SQF-09] [regression] check reports an edit of the written file and nothing before it: ${label}`,
        async () => {
          const { project, text } = await writtenFailures(importStyle, extension);
          expect(await driftOf(project)).toStrictEqual([]);
          const edited = text.replace("['23505', UNIQUE]", "['23505', CHECK]");
          expect(edited).not.toBe(text);
          await writeTree(project.cwd, { [FAILURES_ID]: edited });
          expect(await driftOf(project)).toStrictEqual([FAILURES_ID]);
        },
        PIPELINE_TEST_TIMEOUT_MS,
      );

      it(
        `[SQF-10]${mark} node loads the written file and 23505 gives a UniqueViolation: ${label}`,
        async () => {
          const { project } = await writtenFailures(importStyle, extension);
          await linkWorkspace(project.cwd, [LINKED_PACKAGE[importStyle]]);
          await writeTree(project.cwd, { 'probe.ts': PROBE });
          const ran = await realPorts.exec.run(
            process.execPath,
            ['--conditions=@better-effect/source', 'probe.ts'],
            project.cwd,
          );
          expect(ran.code, ran.stderr).toBe(0);
          expect(ran.stdout).toBe('UniqueViolation');
        },
        PIPELINE_TEST_TIMEOUT_MS,
      );
    }
  }
});
