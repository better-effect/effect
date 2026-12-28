import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { panic, settleSync } from '@better-effect/kernel';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ALL_ROWS } from '../../src/catalogue/generated.ts';
import { CompatGenerateError, generateCompat, markerIDsIn } from '../../src/compat/generate.ts';
import type { CompatGenerateInput } from '../../src/compat/generate.ts';
import { compatMarker, compatTable } from '../../src/compat/table.ts';
import type { CompatPiece } from '../../src/compat/table.ts';
import { isRecord } from '../../src/kit/ast.ts';
import { COMPAT_TEXTS } from '../support/preset-members.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '../..');
const PIECES: readonly CompatPiece[] = compatTable();
const RULE_IDS: readonly string[] = PIECES.map((entry) => entry.ruleId);

const scratchRoots: string[] = [];

afterAll(() => {
  for (const root of scratchRoots) rmSync(root, { recursive: true, force: true });
});

const repositoryTableInput = (): CompatGenerateInput => ({
  rows: PIECES,
  handWrittenIds: ALL_ROWS.map((entry) => entry.id),
  markerIds: [],
});

function loadGenerated(text: string): Readonly<Record<string, unknown>> {
  const root = mkdtempSync(path.join(os.tmpdir(), 'compat-generated-'));
  scratchRoots.push(root);
  const file = path.join(root, 'generated.ts');
  writeFileSync(file, text);
  const script = [
    `const loaded = await import(${JSON.stringify(pathToFileURL(file).href)});`,
    'const rows = loaded.COMPAT_ROWS;',
    'const frozen = Object.isFrozen(rows) && rows.every((row) => Object.isFrozen(row));',
    'process.stdout.write(JSON.stringify({ rows, frozen, markers: loaded.COMPAT_RULE_MARKERS }));',
  ].join('\n');
  const printed = execFileSync(process.execPath, ['--input-type=module', '--eval', script], {
    encoding: 'utf8',
  });
  const parsed: unknown = JSON.parse(printed);
  return isRecord(parsed) ? parsed : {};
}

function generatedRows(): readonly Readonly<Record<string, unknown>>[] {
  const { rows } = loadGenerated(generateCompat(repositoryTableInput()).generated);
  return Array.isArray(rows) ? rows.filter(isRecord) : [];
}

function failureOf(input: CompatGenerateInput): unknown {
  const settled = settleSync(() => generateCompat(input));
  return settled.kind === 'defect' ? settled.defect : undefined;
}

function expectGenerateError(input: CompatGenerateInput, message: string): void {
  const failure = failureOf(input);
  expect(failure, message).toBeInstanceOf(CompatGenerateError);
  expect(failure).toHaveProperty('message', message);
}

const counted = <T extends object>(target: T, reads: Map<string, number>, label: string): T =>
  new Proxy(target, {
    get: (holder, key, receiver): unknown => {
      const name = `${label}.${String(key)}`;
      reads.set(name, (reads.get(name) ?? 0) + 1);
      return Reflect.get(holder, key, receiver);
    },
  });

describe('[compat-generate][DL-236] the compat table generates one rule row and one guide section per piece', () => {
  it('[CPG-01] for the repository table the generated text holds one frozen catalogue row per piece, in table order', () => {
    const loaded = loadGenerated(generateCompat(repositoryTableInput()).generated);
    const rows = Array.isArray(loaded['rows']) ? loaded['rows'].filter(isRecord) : [];
    expect(loaded['frozen']).toBe(true);
    expect(
      rows.map(({ messages, ...fields }) => ({
        ...fields,
        messageKeys: isRecord(messages) ? Object.keys(messages) : [],
      })),
    ).toStrictEqual(
      RULE_IDS.map((id) => ({
        id,
        kind: 'enforce',
        goal: 'A kept Effect behaviour is reported until it is removed (DL-236)',
        severity: 'warn',
        needs: 'syntax',
        fix: 'none',
        engine: 'L1',
        presets: ['migrate-from-effect'],
        host: ['oxlint'],
        status: 'built',
        docRow: 'compat table (DL-236)',
        messageKeys: ['compat'],
      })),
    );
  });

  it('[CPG-02] a row message splits at the semicolon into what and fix, and the fix names the written code span in place of it', () => {
    const messages = new Map(generatedRows().map((entry) => [entry['id'], entry['messages']]));
    for (const index of [0, 4]) {
      const [what, fix] = COMPAT_TEXTS[index] ?? ['', ''];
      const id = RULE_IDS[index] ?? '';
      expect(messages.get(id), id).toStrictEqual({ compat: { what, fix } });
    }
  });

  it('[CPG-03] the generated text exports the rule name union and the marker of each rule', () => {
    const { generated } = generateCompat(repositoryTableInput());
    const start = generated.indexOf('export type CompatRuleName =');
    const union = generated.slice(start, generated.indexOf(';', start));
    expect(start).toBeGreaterThanOrEqual(0);
    expect(generated).toContain(
      [
        '/**',
        ' * The name of a rule that reports a kept Effect behaviour.',
        ' * @see https://better-effect.dev/api/lint/CompatRuleName',
        ' */',
        'export type CompatRuleName =',
      ].join('\n'),
    );
    expect([...union.matchAll(/'([a-z0-9-]+)'/g)].map((match) => match[1])).toStrictEqual(RULE_IDS);
    expect(loadGenerated(generated)['markers']).toStrictEqual(
      Object.fromEntries(PIECES.map((entry) => [entry.ruleId, compatMarker(entry.id)])),
    );
  });

  it('[CPG-04] the guide block holds one section per row, in table order, with the decisions, the severity and the fix', () => {
    const { guideBlock } = generateCompat(repositoryTableInput());
    expect(guideBlock.split('\n').filter((line) => line !== '')).toStrictEqual(
      PIECES.flatMap((entry, index) => {
        const [what, fix] = COMPAT_TEXTS[index] ?? ['', ''];
        return [
          `### rule-${entry.ruleId}`,
          `${what} (${entry.decisions.join(', ')}). Severity: warn. Fix: ${fix}.`,
        ];
      }),
    );
  });

  it('[CPG-05] marker ids of known pieces change no output, and a marker id that names no row fails and the message names the id (invalid)', () => {
    const input = repositoryTableInput();
    const known = PIECES.map((entry) => entry.id);
    expect(generateCompat({ ...input, markerIds: known })).toStrictEqual(generateCompat(input));
    for (const unknownId of ['no-such-piece', 'wire-tag-extra']) {
      expectGenerateError(
        { ...input, markerIds: ['wire-tag', unknownId] },
        `the marker id \`${unknownId}\` names no row of the compat table`,
      );
    }
  });

  it('[CPG-06] a row whose rule id a hand-written rule has fails and the message names the rule id and the piece, and the same rows pass without that hand-written id (invalid)', () => {
    const input = repositoryTableInput();
    const handWrittenIds = [...input.handWrittenIds, 'no-legacy-fixed-window'];
    expectGenerateError(
      { ...input, handWrittenIds },
      'the rule id `no-legacy-fixed-window` of the compat piece `fixed-window` is the id of a hand-written rule',
    );
    expect(generateCompat(input).generated).toContain("'no-legacy-fixed-window'");
  });

  it('[CPG-07] a row message with no semicolon fails and the message names the piece (invalid)', () => {
    const unsplit = PIECES.map((entry, index) =>
      index === 0 ? { ...entry, message: 'One sentence with no second part.' } : entry,
    );
    expectGenerateError(
      { ...repositoryTableInput(), rows: unsplit },
      'the message of the compat piece `sequential-concurrency` has no `; ` between its two parts',
    );
  });

  it('[CPG-08] markerIDsIn finds the marker calls and literals in source order, and nothing in other text', () => {
    const source = [
      "const first = compatMarker('alpha');",
      "const second = '@deprecated kept (compat: beta)';",
      "const third = [compatMarker('gamma'), compatMarker(id), compatTable()];",
      '// compat: not-a-marker, (compatible: no)',
      "const fourth = 'text (compat: delta)';",
    ].join('\n');
    expect(markerIDsIn(source)).toStrictEqual(['alpha', 'beta', 'gamma', 'delta']);
    expect(markerIDsIn('export const clean = 1;\n')).toStrictEqual([]);
  });

  it('[CPG-09] rows given as a proxy are read once per field', () => {
    const reads = new Map<string, number>();
    const rows = PIECES.map((entry, index) => counted({ ...entry }, reads, `row${String(index)}`));
    const input = counted({ ...repositoryTableInput(), rows }, reads, 'input');
    generateCompat(input);
    expect([...reads].filter(([, count]) => count !== 1)).toStrictEqual([]);
    expect([...reads.keys()]).toContain('input.markerIds');
    expect([...reads.keys()]).toContain('row0.ruleId');
  });

  it('[CPG-1471-1] a row getter that throws makes the generator fail with that error (exceptional)', () => {
    const original = new Error('the message getter failed');
    const broken = PIECES.map((entry, index) =>
      index === 1
        ? Object.defineProperty({ ...entry }, 'message', { get: (): string => panic(original) })
        : entry,
    );
    expect(failureOf({ ...repositoryTableInput(), rows: broken })).toBe(original);
  });

  it('[CPG-10] the lint package declares the gen:compat script', () => {
    const manifest: unknown = JSON.parse(
      readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'),
    );
    const scripts = isRecord(manifest) && isRecord(manifest['scripts']) ? manifest['scripts'] : {};
    expect(scripts['gen:compat']).toBe('node scripts/compat/gen-compat.ts');
  });
});
