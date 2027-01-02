import { ok } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import {
  AJV_VERSION,
  JSON_SCHEMA_CASES,
  JSON_SCHEMA_TARGETS,
  STRICTER_DOCUMENTS,
  TO_JSON_SCHEMA_VERSION,
} from './support/json-schema-cases.ts';
import type { Family, Target } from './support/json-schema-cases.ts';
import { readReport } from './support/json-schema-report.ts';
import type { Report, ReportRow } from './support/json-schema-report.ts';
import { JSON_SCHEMA_FIXTURE_SOURCE } from './airlocks/json-schema-families-source.ts';

const SCHEMA_DIR = join(import.meta.dirname, '..');
const TSC_PATH = join(SCHEMA_DIR, '..', '..', 'node_modules', 'typescript-7', 'bin', 'tsc');
const CHILD_TIMEOUT_MS = 30_000;
const TYPECHECK_TIMEOUT_MS = 120_000;
const TARGET_SCHEMAS: Readonly<Record<Target, string>> = {
  'draft-2020-12': 'https://json-schema.org/draft/2020-12/schema',
  'draft-07': 'http://json-schema.org/draft-07/schema#',
};

let fixtureDir: string | undefined;
let attempted: { readonly report?: Report; readonly failure?: string } | undefined;

function fixture(): string {
  if (fixtureDir === undefined) {
    mkdirSync(join(SCHEMA_DIR, 'out-tsc'), { recursive: true });
    fixtureDir = mkdtempSync(join(SCHEMA_DIR, 'out-tsc', 'json-schema-families-'));
    writeFileSync(join(fixtureDir, 'families.ts'), JSON_SCHEMA_FIXTURE_SOURCE);
  }
  return join(fixtureDir, 'families.ts');
}

function report(): Report {
  if (attempted === undefined) {
    const done = spawnSync(process.execPath, ['--conditions=@better-effect/source', fixture()], {
      cwd: SCHEMA_DIR,
      encoding: 'utf8',
      timeout: CHILD_TIMEOUT_MS,
      env: { ...process.env, NODE_OPTIONS: '' },
    });
    attempted =
      done.status === 0
        ? { report: readReport(done.stdout) }
        : { failure: `${done.stdout}${done.stderr}` };
  }
  ok(attempted.report !== undefined, attempted.failure ?? 'fixture returned no report');
  return attempted.report;
}

function rowFor(rows: readonly ReportRow[], family: Family, id: string, target: Target): ReportRow {
  const found = rows.find((row) => row.family === family && row.id === id && row.target === target);
  ok(found !== undefined, `missing ${family} ${id} ${target}`);
  return found;
}

function bodyOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(bodyOf);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== '$schema'));
}

function assertSamples(
  testCase: (typeof JSON_SCHEMA_CASES)[number],
  row: ReportRow,
  family: Family,
): void {
  if (!row.built) return;
  expect(row.samples).toHaveLength(testCase.samples.length);
  for (const [index, sample] of row.samples.entries()) {
    const pinned = testCase.samples[index];
    ok(pinned !== undefined, `missing pinned sample ${String(index)} for ${testCase.id}`);
    expect(sample.value).toStrictEqual(pinned.value);
    const accepted = testCase.sampleAcceptance?.[family]?.[index] ?? pinned.accepted;
    expect(sample.valid).toBe(accepted);
    expect(sample.matches).toBe(testCase.documentAcceptance?.[family]?.[index] ?? accepted);
  }
}

function assertDocument(row: ReportRow, target: Target, expected: unknown): void {
  expect(row.built).toBe(row.strict.kind !== 'build-error');
  if (!row.built) return;
  const documents: readonly unknown[] = Array.isArray(row.document) ? row.document : [row.document];
  expect(bodyOf(row.document)).toStrictEqual(expected);
  for (const document of documents) {
    expect(isRecord(document) && document['$schema']).toBe(TARGET_SCHEMAS[target]);
  }
}

function withoutPattern(row: ReportRow): ReportRow {
  ok(isRecord(row.document), `${row.family} ${row.id} has no document`);
  const { pattern, ...document } = row.document;
  expect(typeof pattern).toBe('string');
  return { ...row, document };
}

function comparedRows(testCase: (typeof JSON_SCHEMA_CASES)[number]): readonly ReportRow[] {
  const { rows } = report();
  const compared: ReportRow[] = [];
  for (const family of testCase.families) {
    for (const target of JSON_SCHEMA_TARGETS) {
      const row = rowFor(rows, family, testCase.id, target);
      const expected =
        testCase.expected[family][target] ?? testCase.expected[family]['draft-2020-12'];
      const strict = testCase.strict[family];
      expect(row.strict).toStrictEqual(strict);
      const hasPattern = testCase.id === 'JS09' && family === 'zod';
      assertDocument(hasPattern ? withoutPattern(row) : row, target, expected);
      expect(row.compileErrors ?? []).toHaveLength(testCase.id === 'JS14' ? 2 : 0);
      assertSamples(testCase, row, family);
      compared.push(row);
    }
  }
  return compared;
}

function readme(): string {
  return readFileSync(join(SCHEMA_DIR, 'README.md'), 'utf8').replaceAll('\r\n', '\n');
}

function section(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  expect(start, `README.md has no ${heading} heading`).toBeGreaterThanOrEqual(0);
  const level = /^#+/.exec(heading)?.[0].length ?? 0;
  const tail = lines.slice(start + 1);
  const end = tail.findIndex((line) => (/^#+/.exec(line)?.[0].length ?? level + 1) <= level);
  return (end < 0 ? tail : tail.slice(0, end)).join('\n');
}

function tableCells(text: string): readonly (readonly string[])[] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^[|\s:-]+$/.test(line))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

function readSection(text: string, name: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) return {};
  const value = parsed[name];
  return isRecord(value) ? value : {};
}

afterAll(() => {
  if (fixtureDir !== undefined) rmSync(fixtureDir, { recursive: true, force: true });
});

describe('JSON Schema conformance', () => {
  for (const testCase of JSON_SCHEMA_CASES) {
    it(`[${testCase.id}] [${testCase.source}] ${testCase.title} matches every available family and dialect`, () => {
      expect(comparedRows(testCase)).toHaveLength(
        testCase.families.length * JSON_SCHEMA_TARGETS.length,
      );
    });
  }

  it('[JS21] [D-33] only the listed samples are accepted by a validator and rejected by its document', () => {
    for (const target of JSON_SCHEMA_TARGETS) {
      const stricter = report()
        .rows.filter((row) => row.target === target && row.built)
        .flatMap(({ family, id, samples }) =>
          samples
            .filter((sample) => sample.valid && !sample.matches)
            .map(({ value }) => ({ family, id, value })),
        );
      expect(stricter).toStrictEqual(STRICTER_DOCUMENTS);
    }
  });

  it('[JS17] [B-Schema-schema06-03] decode and jsonSchema accept each family wrapper on the same object', () => {
    const document = { $schema: TARGET_SCHEMAS['draft-2020-12'], type: 'string' };
    expect(report().shared).toStrictEqual([
      { family: 'zod', works: true, document },
      { family: 'zod-mini', works: true, document },
      { family: 'valibot', works: true, document },
    ]);
    expect(report().bareErrors.map((entry) => entry.name)).toStrictEqual([
      'TypeError',
      'TypeError',
    ]);
    expect(report().bareErrors[0]?.message).toBe(
      "jsonSchema: the 'zod' validator does not implement Standard JSON Schema",
    );
    expect(report().bareErrors[1]?.message).toBe(
      "jsonSchema: the 'valibot' validator does not implement Standard JSON Schema",
    );
  });

  it('[JS18] [D-33] the schema manifest pins both compiler packages as development dependencies', () => {
    const manifest: unknown = JSON.parse(readFileSync(join(SCHEMA_DIR, 'package.json'), 'utf8'));
    const devDependencies = readSection(JSON.stringify(manifest), 'devDependencies');
    expect(devDependencies['@valibot/to-json-schema']).toBe(TO_JSON_SCHEMA_VERSION);
    expect(devDependencies['ajv']).toBe(AJV_VERSION);
    for (const sectionName of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      const sectionValue = readSection(JSON.stringify(manifest), sectionName);
      expect(sectionValue).not.toHaveProperty('@valibot/to-json-schema');
      expect(sectionValue).not.toHaveProperty('ajv');
    }
  });

  it(
    '[JS19] [D-33] the fixture typechecks with the repository strict compiler flags',
    () => {
      const config = join(fixtureDir ?? dirnameFixture(), 'tsconfig.fixture.json');
      writeFileSync(
        config,
        JSON.stringify({
          extends: '../../../../tsconfig.base.json',
          compilerOptions: {
            noEmit: true,
            types: ['node'],
            composite: false,
            declaration: false,
            declarationMap: false,
            emitDeclarationOnly: false,
            isolatedDeclarations: false,
            rootDir: '../../../..',
          },
          files: ['families.ts'],
        }),
      );
      const done = spawnSync(process.execPath, [TSC_PATH, '-p', config], {
        cwd: SCHEMA_DIR,
        encoding: 'utf8',
        timeout: TYPECHECK_TIMEOUT_MS,
      });
      expect(done.status, `${done.stdout}${done.stderr}`).toBe(0);
    },
    TYPECHECK_TIMEOUT_MS,
  );

  it('[JS20] [D-33] the README documents both wrappers and the pinned string length caveat', () => {
    const text = readme();
    const jsonSchemaSection = section(text, '## JSON Schema');
    expect(text.indexOf('## JSON Schema')).toBeGreaterThan(text.indexOf('## Validators'));
    expect(jsonSchemaSection).toContain('jsonSchema(toJSONSchema(schema))');
    expect(jsonSchemaSection).toContain('jsonSchema(toStandardJsonSchema(schema))');
    expect(jsonSchemaSection).toContain(TO_JSON_SCHEMA_VERSION);
    expect(jsonSchemaSection).toContain('code points');
    expect(jsonSchemaSection).toContain('UTF-16');
    const [header, ...rows] = tableCells(jsonSchemaSection);
    const divergent = rows.filter((cells) => {
      const row = cells.join(' ');
      return row.includes('Valibot') && row.includes('😀');
    });
    expect(header?.slice(-2)).toStrictEqual(['Validator', 'Document']);
    expect(divergent).toHaveLength(1);
    expect(divergent[0]?.slice(-2)).toStrictEqual(['accepted', 'rejected']);
  });
});

function dirnameFixture(): string {
  return fixture().replace(/\/families\.ts$/, '');
}
