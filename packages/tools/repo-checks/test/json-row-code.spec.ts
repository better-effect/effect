import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const PAGES = 'docs/migration/exports/effect';
const SCHEMA_PAGE = 'Schema.md';
const TRANSFORMATION_PAGE = 'SchemaTransformation.md';
const API_SECTION = 'Becomes a better-effect API';
const NOTES_SECTION = 'Notes and gaps';
const FIELD_NOTE = '- JSON text inside a schema field';
const SUMMARY_LINE = '- `Schema.fromJsonString` (interface) → ';
const CALL = '`decodeJSON(Payload)(text)`';
const UNKNOWN_CALL = '`decodeJSON(z.unknown())(text)`';
const CELL_BORDER = /(?<!\\)\|/;
const CHILD_TIMEOUT_MS = 120_000;
const PROGRAM_TIMEOUT_MS = 300_000;

const SHOW = `const show = async (target: Op<unknown, ParseError>) => {
  const done = await run(target);
  if (done.kind !== 'failure') return done;
  return done.error.issues.map((issue) => [done.error.name, ...issue.path.map(String)].join('.'));
};`;

interface Row {
  readonly disposition: string;
  readonly use: string;
}

interface RowKey {
  readonly page: string;
  readonly name: string;
  readonly kind: string;
}

const pageText = (page: string): string => readFileSync(path.join(ROOT, PAGES, page), 'utf8');

const sectionOf = (page: string, title: string): string =>
  pageText(page)
    .split('\n## ')
    .find((section) => section.startsWith(title)) ?? '';

function rowIn(text: string, { page, name, kind }: RowKey): Row {
  const cells = text
    .split('\n')
    .map((line) => line.split(CELL_BORDER).map((cell) => cell.trim()))
    .find((found) => found[1]?.endsWith(`\`${name}\``) === true && found[2] === kind);
  const [, , , disposition, use] = cells ?? [];
  assert(
    disposition !== undefined && use !== undefined,
    `${page} has no row of ${name} (${kind}) in the text that was read`,
  );
  return { disposition, use };
}

const apiRow = (key: RowKey): Row => rowIn(sectionOf(key.page, API_SECTION), key);

const SCHEMA_ROW: RowKey = { page: SCHEMA_PAGE, name: 'Schema.fromJsonString', kind: 'function' };
const UNKNOWN_ROW: RowKey = {
  page: SCHEMA_PAGE,
  name: 'Schema.UnknownFromJsonString',
  kind: 'const',
};
const TRANSFORMATION_ROW: RowKey = {
  page: TRANSFORMATION_PAGE,
  name: 'SchemaTransformation.fromJsonString',
  kind: 'function',
};

const snippetOf = (key: RowKey): string => apiRow(key).use.replaceAll('`', '');

function fieldNote(): string {
  const note = sectionOf(SCHEMA_PAGE, NOTES_SECTION)
    .split('\n')
    .find((line) => line.startsWith(FIELD_NOTE));
  assert(note !== undefined, `${SCHEMA_PAGE} has no note "${FIELD_NOTE}"`);
  return note;
}

function codecOf(note: string): string {
  const codec = note.split('`').find((part) => part.startsWith('z.codec('));
  assert(codec !== undefined, `the note "${FIELD_NOTE}" holds no z.codec definition`);
  return codec;
}

function node(cwd: string, args: readonly string[]): string {
  const child = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  assert(child.status === 0, `${child.stdout}${child.stderr}`);
  return child.stdout;
}

function linkPackages(folder: string): void {
  const modules = path.join(folder, 'node_modules');
  const scope = path.join(modules, '@better-effect');
  mkdirSync(scope, { recursive: true });
  symlinkSync(path.join(ROOT, 'packages/core'), path.join(scope, 'core'), 'dir');
  symlinkSync(path.join(ROOT, 'packages/schema'), path.join(scope, 'schema'), 'dir');
  const zod = path.join(ROOT, 'packages/schema/node_modules/zod');
  symlinkSync(zod, path.join(modules, 'zod'), 'dir');
}

function outputOf(program: string): unknown {
  const folder = mkdtempSync(path.join(tmpdir(), 'json-row-code-'));
  try {
    linkPackages(folder);
    const tsconfig = {
      extends: path.join(ROOT, 'tsconfig.base.json'),
      compilerOptions: {
        noEmit: true,
        composite: false,
        declaration: false,
        emitDeclarationOnly: false,
      },
      files: ['main.ts'],
    };
    writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ type: 'module' }));
    writeFileSync(path.join(folder, 'tsconfig.json'), JSON.stringify(tsconfig));
    writeFileSync(path.join(folder, 'main.ts'), program);
    node(folder, [path.join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', '.']);
    const printed: unknown = JSON.parse(
      node(folder, ['--conditions=@better-effect/source', 'main.ts']),
    );
    return printed;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const callProgram = (): string => `import { run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { decodeJSON } from '@better-effect/schema';
import type { ParseError } from '@better-effect/schema';
import { z } from 'zod/mini';
const Payload = z.object({ id: z.string() });
const fromSchema = (text: string): Op<{ id: string }, ParseError> => ${snippetOf(SCHEMA_ROW)};
const fromUnknown = (text: string): Op<unknown, ParseError> => ${snippetOf(UNKNOWN_ROW)};
const fromTransformation = (text: string): Op<{ id: string }, ParseError> => ${snippetOf(TRANSFORMATION_ROW)};
${SHOW}
const good = JSON.stringify({ id: 'a' });
const wrong = JSON.stringify({ id: 1 });
console.log(JSON.stringify([
  await show(fromSchema(good)), await show(fromSchema('{')), await show(fromSchema(wrong)),
  await show(fromUnknown(good)), await show(fromUnknown('{')),
  await show(fromTransformation(good)), await show(fromTransformation('{')),
  await show(fromTransformation(wrong)),
]));
`;

const fieldProgram = (codec: string): string => `import { run, unwrap } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { decode, decodeJSON, encode, encodeJSON } from '@better-effect/schema';
import type { ParseError } from '@better-effect/schema';
import { z } from 'zod/mini';
const Payload = z.object({ id: z.string() });
const jsonText = ${codec};
const Envelope = z.object({ payload: z.pipe(jsonText, Payload) });
const decodeField = (payload: string): Op<{ payload: { id: string } }, ParseError> =>
  decode(Envelope)({ payload });
${SHOW}
console.log(JSON.stringify([
  await show(decodeField(JSON.stringify({ id: 'a' }))),
  await show(decodeField('{')),
  await show(decodeField(JSON.stringify({ id: 1 }))),
  await show(encode(Envelope)({ payload: { id: 'a' } })),
]));
`;

describe('the conversion rows of JSON text', () => {
  it('[JRC-01] the two Schema rows are better-effect calls of decodeJSON @DL-455', () => {
    expect(apiRow(SCHEMA_ROW)).toStrictEqual({ disposition: 'package', use: CALL });
    expect(apiRow(UNKNOWN_ROW)).toStrictEqual({ disposition: 'package', use: UNKNOWN_CALL });
  });

  it('[JRC-02] the transformation row is the same call and its page drops jsonText @DL-455', () => {
    expect(apiRow(TRANSFORMATION_ROW)).toStrictEqual({ disposition: 'package', use: CALL });
    expect(pageText(TRANSFORMATION_PAGE)).not.toContain('jsonText');
  });

  it('[JRC-03] the interface row and the summary line name the decodeJSON call @DL-455', () => {
    const row = rowIn(pageText(SCHEMA_PAGE), { ...SCHEMA_ROW, kind: 'interface' });
    const summary = pageText(SCHEMA_PAGE)
      .split('\n')
      .find((line) => line.startsWith(SUMMARY_LINE));
    expect(row.use).toContain(CALL);
    expect(summary).toContain(CALL);
  });

  it(
    '[JRC-04] the calls of the rows type-check and give a value or a ParseError @DL-455',
    () => {
      const good = { kind: 'ok', value: { id: 'a' } };
      const payload = [good, ['ParseError'], ['ParseError.id']];
      expect(outputOf(callProgram())).toStrictEqual([...payload, good, ['ParseError'], ...payload]);
    },
    PROGRAM_TIMEOUT_MS,
  );

  it(
    '[JRC-05] the codec of the field note reports each failure at the path of the field @DL-455',
    () => {
      const note = fieldNote();
      const codec = codecOf(note);
      expect(note).toContain('`z.pipe(jsonText, Payload)`');
      expect(codec).not.toMatch(/JSON\.parse|JSON\.stringify|\btry\b/);
      const value = { id: 'a' };
      expect(outputOf(fieldProgram(codec))).toStrictEqual([
        { kind: 'ok', value: { payload: value } },
        ['ParseError.payload'],
        ['ParseError.payload.id'],
        { kind: 'ok', value: { payload: JSON.stringify(value) } },
      ]);
    },
    PROGRAM_TIMEOUT_MS,
  );
});
