import { describe, expect, it } from '@rstest/core';
import { resultProblems, withDefaultEffects } from '../src/result-schema.ts';
import { sampleResult } from '@better-effect/zf-testkit';

function withEffect(effect: Readonly<Record<string, unknown>>): unknown {
  return {
    ...sampleResult({ outcome: 'handed-off', releaseReason: 'handoff' }),
    effects: [effect],
  };
}

function withTrace(trace: unknown): unknown {
  return { ...sampleResult(), trace };
}

describe('result schema: unit tests generated from this BDD description. Given a result file with an effect, When it holds a field that its effect kind does not have or a text longer than its cap, Then the schema refuses it; a comment without on is read as a comment on the issue; the lists of the trace have a cap; a change with a base and a message and no patch is valid, a patch is optional, an unknown field and a base that is no commit are refused (RSC-05).', () => {
  it('[RSC-01] an extra field in an effect is refused, inside a oneOf variant (invalid)', () => {
    expect(resultProblems(withEffect({ kind: 'push', note: 'x' }))).toStrictEqual([
      '#/effects/0: matches 0 of 19 alternatives of oneOf, expected exactly 1',
    ]);
    expect(resultProblems(withEffect({ kind: 'push' }))).toStrictEqual([]);
  });

  it('[RSC-02] a text over its cap is refused and a text at the cap passes (invalid, valid)', () => {
    const label = (size: number) => withEffect({ kind: 'add-label', label: 'l'.repeat(size) });
    expect(resultProblems(label(50))).toStrictEqual([]);
    expect(resultProblems(label(51)).length).toBeGreaterThan(0);
    const status = (size: number) =>
      withEffect({ kind: 'verdict-status', state: 'success', description: 'd'.repeat(size) });
    expect(resultProblems(status(140))).toStrictEqual([]);
    expect(resultProblems(status(141)).length).toBeGreaterThan(0);
    expect(resultProblems({ ...sampleResult(), runId: 'r'.repeat(201) })).toStrictEqual([
      '#/runId: longer than 200 characters',
    ]);
  });

  it('[RSC-03] a comment with no on passes the schema and decodes with on issue (valid)', () => {
    const effect = { kind: 'comment', marker: 'none', bodyFile: 'bodies/0.md' };
    const raw = withEffect(effect);
    expect(resultProblems(raw)).toStrictEqual([]);
    expect(withDefaultEffects(raw)).toMatchObject({
      effects: [{ kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'bodies/0.md' }],
    });
    expect(withDefaultEffects(withEffect({ ...effect, on: 'pr' }))).toMatchObject({
      effects: [{ on: 'pr' }],
    });
  });

  it('[RSC-04] the trace lists have a cap on their items (exceptional)', () => {
    expect(
      resultProblems(withTrace({ read: Array.from({ length: 201 }, () => 'a.md'), offPath: [] })),
    ).toStrictEqual(['#/trace/read: more than 200 items']);
    expect(
      resultProblems(
        withTrace({
          read: [],
          offPath: Array.from({ length: 51 }, () => ({ kind: 'guess', file: 'a', missing: 'b' })),
        }),
      ),
    ).toStrictEqual(['#/trace/offPath: more than 50 items']);
    expect(resultProblems(withTrace({ read: ['f'.repeat(513)], offPath: [] }))).toStrictEqual([
      '#/trace/read/0: longer than 512 characters',
    ]);
  });

  it('[RSC-05] a change needs a base and a message, the patch is optional and no other field is allowed (valid, invalid)', () => {
    const base = 'a'.repeat(40);
    const withChange = (change: unknown): unknown => ({
      ...sampleResult({ outcome: 'needs-input', effects: [] }),
      change,
    });
    expect(resultProblems(withChange({ base, message: 'Edit x' }))).toStrictEqual([]);
    expect(resultProblems(withChange({ base, message: 'Edit x', patch: 'diff\n' }))).toStrictEqual(
      [],
    );
    expect(resultProblems(withChange({ base }))).toStrictEqual([
      '#/change: missing required property message',
    ]);
    expect(resultProblems(withChange({ base: 'short', message: 'Edit x' })).length).toBeGreaterThan(
      0,
    );
    expect(
      resultProblems(withChange({ base, message: 'Edit x', files: [] })).length,
    ).toBeGreaterThan(0);
    expect(resultProblems(withChange({ base, message: 'm'.repeat(201) })).length).toBeGreaterThan(
      0,
    );
  });

  const withTrailers = (trailers: unknown): unknown => ({
    ...sampleResult({ outcome: 'needs-input', effects: [] }),
    change: { base: 'a'.repeat(40), message: 'Edit x', trailers },
  });

  it('[RSC-06] a change takes rename lines, the formatter line or an empty list (valid)', () => {
    const accepted = [
      ['Rename-only: guideUrl -> guideURL', 'Rename-only: _old1 -> $new2'],
      ['Formatter-only: true'],
      [],
    ];
    expect(accepted.map((trailers) => resultProblems(withTrailers(trailers)))).toStrictEqual([
      [],
      [],
      [],
    ]);
  });

  it('[RSC-07] [regression] a bad line or a bad list is one problem under the trailers of the change (invalid, exceptional)', () => {
    const lines: readonly unknown[] = [
      '',
      'Rename-only: 1old -> next',
      'Rename-only: old -> 2next',
      'Rename-only: "src/a.ts" -> b',
      'Rename-only:old -> next',
      'Rename-only: old->next',
      'Rename-only: old -> next and more',
      ' Rename-only: old -> next',
      'Co-authored-by: someone',
      'Formatter-only: false',
      'Formatter-only: true ',
      'Rename-only: old -> next\r\n',
      'Rename-only: old -> next\n',
      'Formatter-only: true\nCo-authored-by: someone',
      'Rename-only: old -> next\0',
      'Rename-only: old -> next\n\nA second message',
      null,
      7,
    ];
    const lists: readonly unknown[] = [null, 'Formatter-only: true', {}];
    const bad = [...lines.map((line) => [line]), ...lists];
    for (const trailers of bad) {
      expect(resultProblems(withTrailers(trailers))).toStrictEqual([
        expect.stringMatching(/^#\/change\/trailers[/:]/u),
      ]);
    }
  });

  it('[RSC-08] 100 lines and 1000 characters pass, one more of either is refused (valid, invalid)', () => {
    const head = 'Rename-only: a -> ';
    const long = (size: number): string => `${head}${'b'.repeat(size - head.length)}`;
    const many = (count: number): readonly string[] =>
      Array.from({ length: count }, (_, i) => `Rename-only: old${String(i)} -> new${String(i)}`);
    expect(resultProblems(withTrailers(many(100)))).toStrictEqual([]);
    expect(resultProblems(withTrailers(many(101)))).toStrictEqual([
      '#/change/trailers: more than 100 items',
    ]);
    expect(resultProblems(withTrailers([long(1000)]))).toStrictEqual([]);
    expect(resultProblems(withTrailers([long(1001)]))).toStrictEqual([
      '#/change/trailers/0: longer than 1000 characters',
    ]);
  });
});
