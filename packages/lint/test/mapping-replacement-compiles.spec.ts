import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { KNOWN_NAMES, MAPPING } from '../src/mapping.ts';
import { CONTEXT_CALLS, asFunctions, snippetsOf } from './support/mapping-snippets.ts';
import type { Replacement, Snippet } from './support/mapping-snippets.ts';
import { TYPED_CORE_FOLDER, exportsOf, typeProblems } from './support/typed-snippets.ts';

const SCOPE = '@better-effect/';
const MEMO_MEMBERS: readonly string[] = ['clear', 'invalidate'];
const PRELUDE = readFileSync(path.join(TYPED_CORE_FOLDER, 'mapping-prelude.txt'), 'utf8');
const FIRST_SNIPPET_LINE = PRELUDE.split('\n').length + 1;

const values = KNOWN_NAMES.filter(({ typeOnly }) => !typeOnly);

function plannedValues(): readonly string[] {
  const packages = [...new Set(values.map(({ from }) => from))];
  const shipped = new Map(packages.map((from) => [from, exportsOf(from.slice(SCOPE.length))]));
  return values
    .filter(({ name, from }) => shipped.get(from)?.has(name) !== true)
    .map(({ name }) => name);
}

function problemsIn(snippets: readonly Snippet[]): readonly string[] {
  const text = `${PRELUDE}\n${asFunctions(snippets)}`;
  return typeProblems([{ name: 'mapping.ts', text }]).map((problem) => {
    const snippet = snippets[problem.line - FIRST_SNIPPET_LINE];
    const place = snippet === undefined ? `line ${String(problem.line)}` : snippet.key;
    return `${place}: ${snippet?.code ?? 'the prelude'}: ${problem.text}`;
  });
}

const missingMemoMembers = (): readonly string[] =>
  MEMO_MEMBERS.filter(
    (member) =>
      problemsIn([{ key: member, code: `return memo(() => sub, { key: () => 'a' }).${member}` }])
        .length > 0,
  );

const calls: readonly string[] = [...values.map(({ name }) => name), ...CONTEXT_CALLS];

const snippetsIn = (rows: readonly Replacement[]): readonly Snippet[] =>
  rows.flatMap((row) => snippetsOf(row, calls));

const row = (replacement: string): Replacement => ({ key: 'Effect.sample', replacement });

const codesOf = (replacement: string): readonly string[] =>
  snippetsIn([row(replacement)]).map(({ code }) => code);

describe('the code in the mapping replacements', () => {
  it('[RTC-01] each replacement that calls only what the packages ship compiles', () => {
    const planned = [...plannedValues(), ...missingMemoMembers()];
    const callsPlanned = new RegExp(String.raw`\b(?:${['never', ...planned].join('|')})\(`, 'u');
    const snippets = snippetsIn(MAPPING).filter(({ code }) => !callsPlanned.test(code));

    expect(snippets.length).toBeGreaterThan(100);
    expect(problemsIn(snippets)).toStrictEqual([]);
  });

  it('[RTC-02] a call in plain words, a code span and a placeholder for an op give code', () => {
    expect(codesOf('settle(op), then causeOf(outcome) when it is not ok')).toStrictEqual([
      'settle(sub)',
      'causeOf(outcome)',
    ]);
    expect(codesOf('`await use(sub)` and drop the value')).toStrictEqual(['await use(sub)']);
    expect(codesOf("orElse(sub, (e) => handler(')')); then stop")).toStrictEqual([
      "orElse(sub, (e) => handler(')'))",
    ]);
    expect(codesOf('`switch (use(x)) { case 1: …; case 2: … }`')).toStrictEqual([
      'switch (use(x)) { case 1: ; case 2:  }',
    ]);
  });

  it('[RTC-03] an op with no name, a settle with no use and an extra argument are problems with their row (invalid)', () => {
    const wrong = [
      'op()(async () => value)',
      '`const o = await settle(sub); return o.kind`',
      'shield(op, 2)',
    ];
    expect(problemsIn(snippetsIn(wrong.map(row)))).toStrictEqual([
      'Effect.sample: op()(async () => value): Expected 1 arguments, but got 0.',
      "Effect.sample: const o = await settle(sub); return o.kind: Property 'kind' does not exist on type 'Op<Result<number, E>, never, R>'.",
      'Effect.sample: shield(sub, 2): Expected 1 arguments, but got 2.',
    ]);
  });

  it('[RTC-04] prose, a call that stays open and a sketch with dots give no broken code (exceptional)', () => {
    expect(codesOf('')).toStrictEqual([]);
    expect(codesOf('a plain value, and a reuse(x) of it')).toStrictEqual([]);
    expect(codesOf('any([...]): the first success wins')).toStrictEqual([]);
    expect(codesOf('`op<Spec>(…)`')).toStrictEqual([]);
    expect(codesOf('settle(op')).toStrictEqual(['settle(sub']);
  });
});
