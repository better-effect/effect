import { describe, expect, it } from '@rstest/core';
import { caseKeyOf, onMain } from '../src/gate-red-cases.ts';
import { GOOD_PREFLIGHT, gate } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  AFFECTED_FILE,
  GRAPH,
  GRAPH_FILE,
  OUTSIDE_REPO,
  OUTSIDE_SPEC,
  RED_REPO,
  RED_SPEC,
  assertion,
  failedTasksFooter,
  loadError,
  reportOf,
  rerunRule,
  stub,
  stubAtLoad,
  stubError,
  taskLog,
} from './support/gate-logs.ts';
import type { Failure } from './support/gate-logs.ts';

const FAILED_AFFECTED = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
const RED_DIFF = `${RED_REPO}\ntools/src/bench-core.ts\n`;
const MAIN_SPEC_KEY = `origin/main:${RED_REPO}`;

function redRun(
  failures: readonly Failure[],
  more: { readonly main?: string; readonly details?: number; readonly diff?: string } = {},
): Setup {
  const log =
    taskLog(
      'tools:test',
      reportOf(failures, more.details === undefined ? {} : { details: more.details }),
    ) + failedTasksFooter(['tools:test']);
  return {
    input: { state: 'red', expectedRedFailures: true },
    rules: [
      rerunRule([OUTSIDE_SPEC], 'fail'),
      { match: ['pnpm', 'preflight'], output: { stdout: FAILED_AFFECTED } },
    ],
    files: { [GRAPH_FILE]: GRAPH, [AFFECTED_FILE]: log },
    git: {
      diff: more.diff ?? RED_DIFF,
      ...(more.main === undefined ? {} : { files: { [MAIN_SPEC_KEY]: more.main } }),
    },
  };
}

function problemOf(result: Awaited<ReturnType<typeof gate>>['result']): string {
  return result.kind === 'follow-up' ? result.findings.map((found) => found.what).join('; ') : '';
}

describe('the RED cases of the group affected: unit tests generated from this BDD description: Given a RED run whose group affected failed in a spec that the RED commits changed, When the gate classifies each failing case, Then a titled case that the change adds is a RED failure whatever its error type (GRK-01, GRK-04, GRK-05, GRK-06), a spec that does not load is a finding (GRK-02, GRK-14), a spec that fails on a stub of the change while it loads is a RED failure (GRK-13), an old case that fails with an assertion or on a stub is an expected failure that the notes name (GRK-03, GRK-11), an old case that fails with another error is a finding (GRK-12), an unreadable spec on origin/main is a fault of the runner (GRK-07), and a failing spec that the change did not touch passes only with a stub error from a file of the change (GRK-08)', () => {
  it('[GRK-01] a stub error and an assertion in a new case are RED failures (valid)', async () => {
    const { result } = await gate(
      redRun([stubError(RED_SPEC, '[BB-01] passes', 'x.ts'), assertion(RED_SPEC, '[BB-02] adds')]),
    );
    expect(result).toMatchObject({ kind: 'pass', notes: [] });
  });

  it('[GRK-02] a RED spec that does not load is a finding with its first message line (invalid)', async () => {
    const { result } = await gate(redRun([loadError(RED_SPEC)]));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(problemOf(result)).toBe(
      `The RED spec ${RED_REPO} does not load: Cannot find module ./missing.ts. A compile error or a broken import is no RED failure.`,
    );
  });

  it('[GRK-03] an old case of a touched spec that fails with an assertion is accepted as an expected failure of the RED and is named in the notes (valid)', async () => {
    const main = "it('[BB-09] an old case', () => {});";
    const { result } = await gate(
      redRun([assertion(RED_SPEC, '[BB-09] an old case'), stub(RED_SPEC, '[BB-10] a new case')], {
        main,
      }),
    );
    expect(result).toStrictEqual({
      kind: 'pass',
      head: result.kind === 'pass' ? result.head : '',
      notes: [
        'existing cases that fail at RED on a value, accepted because expectedRedFailures is true: [BB-09]',
      ],
    });
  });

  it('[GRK-11] an old case of a touched spec that fails on a stub is expected: it passes the gate and counts as the failing case of a RED that changes only existing cases (valid)', async () => {
    const main = "it('[BB-09] an old case', () => {});";
    const { result } = await gate(
      redRun([stubError(RED_SPEC, '[BB-09] an old case', 'tools/src/bench-core.ts')], { main }),
    );
    expect(result).toStrictEqual({
      kind: 'pass',
      head: result.kind === 'pass' ? result.head : '',
      notes: ['existing cases that fail on a stub at RED: [BB-09]'],
    });
  });

  it('[GRK-12] an old case of a touched spec that fails with another error than a stub or an assertion is a finding that names the exit (invalid)', async () => {
    const main = "it('[BB-09] an old case', () => {});";
    const { result } = await gate(
      redRun([stubError(RED_SPEC, '[BB-09] an old case', 'tools/src/bench-core.ts', 'TypeError')], {
        main,
      }),
    );
    expect(problemOf(result)).toBe(
      `The existing case [BB-09] of ${RED_REPO} fails with TypeError, which is no stub and no assertion. An old case may fail at RED on a stub of the plan, or on a value that a stub gives, and only then. Fix the change that breaks it.`,
    );
  });

  it('[GRK-13] a spec that hits a stub of the change while it loads is a RED failure, and a note names it (valid)', async () => {
    const { result } = await gate(
      redRun([stubAtLoad(RED_SPEC, 'tools/src/bench-core.ts')], {
        diff: `${RED_REPO}\ntools/src/bench-core.ts\n`,
      }),
    );
    expect(result).toStrictEqual({
      kind: 'pass',
      head: result.kind === 'pass' ? result.head : '',
      notes: [`RED specs that hit a stub of the change while they load: ${RED_REPO}`],
    });
  });

  it('[GRK-14] a load failure with the type NotImplemented whose frame is no file of the change, and a load failure of another type, stay findings (invalid)', async () => {
    const foreign = await gate(redRun([stubAtLoad(RED_SPEC, 'tools/src/other-file.ts')]));
    expect(problemOf(foreign.result)).toBe(
      `The RED spec ${RED_REPO} does not load: not implemented (RED placeholder). A compile error or a broken import is no RED failure.`,
    );
    const broken = await gate(redRun([loadError(RED_SPEC)]));
    expect(problemOf(broken.result)).toContain('does not load');
  });

  it('[GRK-04] a TypeError in a new case is a RED failure: the error type is free (valid)', async () => {
    const failure: Failure = { ...assertion(RED_SPEC, '[BB-03] a case'), type: 'TypeError' };
    const { result } = await gate(redRun([failure]));
    expect(result.kind).toBe('pass');
  });

  it('[GRK-05] a case from the failure list past the first details, with no type, is RED (exceptional)', async () => {
    const many = Array.from({ length: 6 }, (_, at) => stub(RED_SPEC, `[BB-${String(at + 20)}] c`));
    const { result } = await gate(redRun(many, { details: 2 }));
    expect(result).toMatchObject({ kind: 'pass', notes: [] });
  });

  it('[GRK-06] a new spec file that origin/main lacks makes every titled case new (valid)', async () => {
    const { result, s } = await gate(redRun([assertion(RED_SPEC, '[BB-01] a case')]));
    expect(result.kind).toBe('pass');
    expect(s.git.calls.some((call) => call.method === 'showFile')).toBe(true);
  });

  it('[GRK-07] an unreadable spec on origin/main is a fault of the runner (exceptional)', async () => {
    const { result } = await gate({
      ...redRun([stub(RED_SPEC)]),
      tweak: (git) => {
        git.failNext('showFile', 'fatal: bad object');
        return git;
      },
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: preflight: the spec ${RED_REPO} cannot be read on origin/main`,
    });
  });

  it('[GRK-08] a failing spec that the change did not touch passes only with a stub error from a file of the change (invalid, valid)', async () => {
    const touched = `${RED_REPO}\ntools/src/not-yet.ts\n`;
    const frame = 'tools/src/not-yet.ts';
    const accepted = await gate(
      redRun([stub(RED_SPEC), stubError(OUTSIDE_SPEC, '[X-01] old', frame)], { diff: touched }),
    );
    expect(accepted.result).toMatchObject({ kind: 'pass' });
    const foreign = await gate(
      redRun([stub(RED_SPEC), stubError(OUTSIDE_SPEC, '[X-01] old', 'tools/other.ts')], {
        diff: touched,
      }),
    );
    expect(problemOf(foreign.result)).toBe(
      `the group affected failed in specs that the RED commits did not change: ${OUTSIDE_REPO}`,
    );
    const wrongType = await gate(
      redRun([stubError(OUTSIDE_SPEC, '[X-01] old', frame, 'AssertionError')], { diff: touched }),
    );
    expect(wrongType.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GRK-10] a failing case of an unchanged spec with the error type NotImplemented and only the stub helper as its frame is accepted, and any other type there still refuses (valid, invalid)', async () => {
    const touched = `${RED_REPO}\ntools/src/not-yet.ts\n`;
    const helper =
      '/Users/valorkin/work/better-effect/effect/packages/kernel/src/not-implemented.ts';
    const accepted = await gate(
      redRun([stub(RED_SPEC), stubError(OUTSIDE_SPEC, '[X-01] old', helper)], { diff: touched }),
    );
    expect(accepted.result).toMatchObject({ kind: 'pass' });
    const typeError = await gate(
      redRun([stub(RED_SPEC), stubError(OUTSIDE_SPEC, '[X-01] old', helper, 'TypeError')], {
        diff: touched,
      }),
    );
    expect(problemOf(typeError.result)).toBe(
      `the group affected failed in specs that the RED commits did not change: ${OUTSIDE_REPO}`,
    );
    const foreign = await gate(
      redRun([stub(RED_SPEC), stubError(OUTSIDE_SPEC, '[X-01] old', 'tools/src/other-file.ts')], {
        diff: touched,
      }),
    );
    expect(foreign.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GRK-09] the key of a case is its test id or the last part of its title (valid)', () => {
    expect(caseKeyOf('suite > [ABC-12] does a thing (valid)')).toBe('[ABC-12]');
    expect(caseKeyOf('suite > inner > does a thing')).toBe('does a thing');
    expect(caseKeyOf('plain')).toBe('plain');
  });

  it('[GRK-15] a title with no id is found on origin/main in the raw form and in each escaped form of a quote, and an id is found only by its id (valid, invalid, exceptional)', () => {
    const main =
      "it('does a \\'quoted\\' thing', () => {});\nit(\"says \\\"hi\\\"\", () => {});\nit('[ABC-12] x', () => {});";
    expect(onMain(main, "does a 'quoted' thing")).toBe(true);
    expect(onMain(main, 'says "hi"')).toBe(true);
    expect(onMain(main, 'does a thing')).toBe(false);
    expect(onMain(main, '[ABC-12]')).toBe(true);
    expect(onMain(main, '[ABC-13]')).toBe(false);
    expect(onMain('plain text', "it's")).toBe(false);
  });
});
