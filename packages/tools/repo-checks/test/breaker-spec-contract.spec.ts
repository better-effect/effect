import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJsonSync } from '@better-effect/tools-io/script-io';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { SCAN_ROOT, parsed, parsedText } from './support/source-scan.ts';

const REPORT = 'packages/schedule/etc/schedule.api.md';
const SOURCE = 'docs/specs/api-sources/schedule.d.ts';
const LEDGER = 'docs/specs/behaviour-ledger-all.jsonl';
const BEHAVIOUR = 'docs/specs/behaviour-spec-all.md';
const ROW_START = '{"id":"B-CircuitBreaker-misc01-';
const TARGET = '@better-effect/schedule#breaker';
const PORT_IMPORT = 'import type { KeyValueStore } from "./cache.js";';
const SHARED_SHAPES = ['BreakerOptions', 'BreakerRecord', 'breaker'] as const;

interface BreakerRow {
  readonly id: string;
  readonly kind: string;
  readonly target: string;
  readonly statement: string;
}

function read(file: string): string {
  return readFileSync(path.join(SCAN_ROOT, file), 'utf8');
}

function shippedSource(): ts.SourceFile {
  const [, code = ''] = read(REPORT).split('```ts\n');
  return parsedText('schedule.api.ts', code.split('\n```')[0] ?? '');
}

function isNamed(statement: ts.Statement, name: string): boolean {
  const named =
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement);
  return named && statement.name?.text === name;
}

function shapeOf(source: ts.SourceFile, name: string): string {
  const found = source.statements.find((statement) => isNamed(statement, name));
  if (found === undefined) return '';
  const printer = ts.createPrinter({ removeComments: true });
  const print = (node: ts.Node): string =>
    printer
      .printNode(ts.EmitHint.Unspecified, node, source)
      .replace('declare ', '')
      .replaceAll("'", '"')
      .replaceAll(/\s+/gu, ' ');
  if (!ts.isInterfaceDeclaration(found)) return print(found);
  return [name, ...found.members.map((member) => print(member)).toSorted()].join(' ');
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function rowOf(line: string): BreakerRow {
  const row = parseJsonSync(line, LEDGER);
  const value: Readonly<Record<string, unknown>> =
    row.kind === 'ok' && isRecord(row.value) ? row.value : {};
  return {
    id: textOf(value['id']),
    kind: textOf(value['kind']),
    target: textOf(value['beTarget']),
    statement: textOf(value['statement']),
  };
}

function breakerRows(): readonly BreakerRow[] {
  return read(LEDGER)
    .split('\n')
    .filter((line) => line.startsWith(ROW_START))
    .map((line) => rowOf(line));
}

describe('the breaker part of the specs', () => {
  it('[ASE-4415-1] the spec declares the options, the record and the function that the package ships @DL-171', () => {
    const shipped = shippedSource();
    const spec = parsed(SOURCE);
    for (const name of SHARED_SHAPES) {
      const shape = shapeOf(shipped, name);
      expect(shape).not.toBe('');
      expect(shapeOf(spec, name)).toBe(shape);
    }
  });

  it('[ASE-4415-2] CircuitOpen has a key only when the breaker has a store @DL-171', () => {
    const shape = shapeOf(parsed(SOURCE), 'CircuitOpen');
    expect(shape).toContain('readonly key?: string;');
    expect(shape).not.toContain('readonly key: string');
  });

  it('[ASE-4415-3] schedule declares no store type of its own and names the one port @DL-171', () => {
    const spec = parsed(SOURCE);
    expect(shapeOf(spec, 'KeyValueStore')).toBe('');
    expect(spec.text).toContain(PORT_IMPORT);
  });

  it('[ASE-4415-4] each breaker row of the ledger is not applicable or names the breaker of schedule @DL-73', () => {
    const rows = breakerRows();
    expect(rows).toHaveLength(10);
    const stale = rows.filter(
      ({ kind, target }) => kind !== 'na' && !(kind === 'spec' && target.startsWith(TARGET)),
    );
    expect(stale.map(({ id }) => id)).toStrictEqual([]);
  });

  it('[ASE-4415-5] no breaker row builds on cockatiel and the behaviour spec holds each statement @DL-101', () => {
    const behaviour = read(BEHAVIOUR);
    const wrong = breakerRows().filter(
      ({ target, statement }) =>
        `${target} ${statement}`.includes('cockatiel') || !behaviour.includes(statement),
    );
    expect(wrong.map(({ id }) => id)).toStrictEqual([]);
  });
});
