import { describe, expect, it } from '@rstest/core';
import { FAKE_SHA } from '@better-effect/zf-testkit';
import { casesOf, retitled } from '../src/gate-red-titles.ts';
import { gate, setup, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  GRAPH,
  GRAPH_FILE,
  RSTEST_BIN,
  passReportOf,
  reportOf,
  stubError,
} from './support/gate-logs.ts';

const ROOT = '/work/wt';
const SPEC = 'tools/test/a.spec.ts';
const OTHER = 'tools/test/b.spec.ts';
const INSIDE = 'test/a.spec.ts';
const LOCAL = ['clean-tree', 'has-commits', 'red-proof'];
const { commands } = setup().input;
const STUB = stubError(INSIDE, 'a suite > [NEW-01] fails on the stub', 'tools/src/a.ts');

const caseOf = (title: string): string => `  it('${title}', () => {});`;
const FAILS = caseOf('[NEW-01] fails on the stub');

interface Trees {
  readonly head: Readonly<Record<string, readonly string[]>>;
  readonly main?: Readonly<Record<string, readonly string[]>>;
}

function blobs(
  ref: string,
  side: Readonly<Record<string, readonly string[]>>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(side).map(([file, lines]) => [`${ref}${file}`, lines.join('\n')]),
  );
}

function grepRule(trees: Trees): NonNullable<Setup['rules']>[number] {
  const { head, main = {} } = trees;
  const files = [
    ...Object.keys(head).map((file) => `HEAD:${file}`),
    ...Object.keys(main).map((file) => `origin/main:${file}`),
  ];
  return { match: ['git', 'grep'], output: { code: 0, stdout: files.join('\n') } };
}

function run(
  trees: Trees,
  input: Partial<NonNullable<Setup['input']>> = {},
  passes = false,
): Setup {
  const { head, main = {} } = trees;
  const report = passes ? passReportOf([INSIDE]) : reportOf([STUB]);
  return {
    rules: [
      { match: ['node', RSTEST_BIN], output: { code: passes ? 0 : 1, stdout: report } },
      grepRule(trees),
    ],
    files: { [GRAPH_FILE]: GRAPH, ...blobs(`${ROOT}/`, head) },
    git: {
      diff: `${SPEC}\ntools/src/a.ts\n`,
      files: blobs('origin/main:', main),
    },
    input: {
      state: 'red',
      expectedRedFailures: true,
      localGates: LOCAL,
      commands: { ...commands, redCaseJudge: { sharedIds: ['^tools/shared/'] } },
      ...input,
    },
  };
}

describe('the titles of the RED cases: unit tests generated from this BDD description: Given a RED change whose specs ran, When red-proof reads the titles that the change adds, Then a new case that passes needs the tag [regression] and a new case that fails must not have it (GRTI-01, GRTI-02), a title that main has already and a case that does not run need no tag (GRTI-03), an id that names one more case is refused with the next free id, and an old duplicate, a ledger id and an id in a folder with shared ids are not (GRTI-04, GRTI-05), a RED with no flag in its result is judged as one that expects its failures and a repair after the approval is not (GRTI-06), with the key off nothing of this runs (GRTI-07), a list of files that git cannot give is a fault of the runner (GRTI-08), and the reader knows quotes, tables and titles with a value (GRTI-09)', () => {
  it('[GRTI-01] a new case that passes and has no tag comes back with the title to write, and with the tag it passes (invalid, valid)', async () => {
    const bare = await gate(run({ head: { [SPEC]: [FAILS, caseOf('[NEW-02] works today')] } }));
    expect(bare.result).toMatchObject({ kind: 'follow-up', gate: 'red-proof' });
    expect(whyOf(bare.result)).toBe(
      `The case [NEW-02] of ${SPEC} passes before the implementation, so its title needs [regression]. Write the title as: [NEW-02] [regression] works today`,
    );
    const lines = [FAILS, caseOf('[NEW-02] [regression] works today')];
    expect((await gate(run({ head: { [SPEC]: lines } }))).result.kind).toBe('pass');
  });

  it('[GRTI-02] a new case that fails on the stub and has the tag comes back (invalid)', async () => {
    const title = '[NEW-01] [regression] fails on the stub';
    const failed = stubError(INSIDE, `a suite > ${title}`, 'tools/src/a.ts');
    const made = run({ head: { [SPEC]: [caseOf(title)] } });
    const [, ...rest] = made.rules ?? [];
    const { result } = await gate({
      ...made,
      rules: [
        { match: ['node', RSTEST_BIN], output: { code: 1, stdout: reportOf([failed]) } },
        ...rest,
      ],
    });
    expect(whyOf(result)).toContain('fails on the stubs and has [regression] in its title');
  });

  it('[GRTI-03] a title of main in this or another spec, also with a new id, and a skipped case need no tag (valid)', async () => {
    const head = {
      [SPEC]: [
        FAILS,
        caseOf('[OLD-01] an old case'),
        caseOf('[NEW-03] a case with a new id'),
        caseOf('[MOV-01] a moved case'),
        "  it.skip('[NEW-04] never runs', () => {});",
      ],
    };
    const main = {
      [SPEC]: [caseOf('[OLD-01] an old case'), caseOf('a case with a new id')],
      [OTHER]: [caseOf('[MOV-01] a moved case')],
    };
    expect((await gate(run({ head, main }))).result.kind).toBe('pass');
  });

  it('[GRTI-04] an id that main or the branch gives to another case is refused, and the next free id is named (invalid)', async () => {
    const main = { [OTHER]: [caseOf('[NEW-01] another case'), caseOf('[NEW-07] the last one')] };
    const { result } = await gate(run({ head: { [SPEC]: [FAILS], ...main }, main }));
    expect(whyOf(result)).toBe(
      `The test id [NEW-01] of a new case in ${SPEC} names one more case in ${OTHER}. One id names one case. The next free id is [NEW-08].`,
    );
    const twice = [FAILS, caseOf('[NEW-01] [regression] a second case')];
    const own = await gate(run({ head: { [SPEC]: twice } }));
    expect(whyOf(own.result)).toContain('The next free id is [NEW-02]');
  });

  it('[GRTI-05] an old duplicate that is only renamed, a ledger id and an id in a folder with shared ids are no finding (valid)', async () => {
    const main = { [SPEC]: [caseOf('[NEW-01] old text'), caseOf('[NEW-01] its old twin')] };
    const renamed = { [SPEC]: [FAILS, caseOf('[NEW-01] its old twin')] };
    expect((await gate(run({ head: renamed, main }))).result.kind).toBe('pass');
    const ledger = [
      FAILS,
      caseOf('[B-Op-1] [regression] one'),
      caseOf('[B-Op-1] [regression] two'),
    ];
    expect((await gate(run({ head: { [SPEC]: ledger } }))).result.kind).toBe('pass');
    const twins = [FAILS, caseOf('[NEW-01] [regression] a twin')];
    const twin = run({ head: { [SPEC]: twins } });
    const shared = { redCaseJudge: { sharedIds: ['^tools/test/'] } };
    const { result } = await gate({
      ...twin,
      input: { ...twin.input, commands: { ...commands, ...shared } },
    });
    expect(result.kind).toBe('pass');
  });

  it('[GRTI-06] failures with no flag in the result pass as RED failures, and with the flag false or after the approval they come back with the hint (valid, invalid)', async () => {
    const head = { [SPEC]: [FAILS] };
    const unset = { expectedRedFailures: false, redFlagUnset: true };
    expect((await gate(run({ head }, unset))).result.kind).toBe('pass');
    const wrong = await gate(run({ head }, { expectedRedFailures: false }));
    expect(whyOf(wrong.result)).toContain('Set `expectedRedFailures` to true');
    const repair = await gate(run({ head }, { ...unset, frozenSha: FAKE_SHA }));
    expect(whyOf(repair.result)).toContain('Set `expectedRedFailures` to true');
    const quiet = await gate(run({ head: { [SPEC]: [caseOf('[NEW-01] works')] } }, unset, true));
    expect(quiet.result.kind).toBe('pass');
  });

  it('[GRTI-07] with the key off a passing case with no tag and a doubled id pass, and git lists nothing (exceptional)', async () => {
    const head = { [SPEC]: [FAILS, caseOf('[NEW-01] works today')] };
    const { result, s } = await gate(run({ head }, { commands }));
    expect(result.kind).toBe('pass');
    expect(s.exec.calls.some((call) => call.args[0] === 'grep')).toBe(false);
  });

  it('[GRTI-08] a git grep that fails is a fault of the runner (exceptional)', async () => {
    const made = run({ head: { [SPEC]: [FAILS] } });
    const [rstest] = made.rules ?? [];
    const { result } = await gate({
      ...made,
      rules: [
        ...(rstest === undefined ? [] : [rstest]),
        { match: ['git', 'grep'], output: { code: 128, stderr: 'fatal: bad revision' } },
      ],
    });
    expect(result.kind === 'failed' ? result.cause : result.kind).toContain(
      'gate-tool-fault: red-proof: the spec files',
    );
  });

  it('[GRTI-09] the reader gives the title of a table and of a double quote, leaves out data and text with no id, and puts the tag after the id (valid, exceptional)', () => {
    const text = [
      "it.each([['a', 1]])('[T-01] gives %s', (name) => {});",
      `it("[T-02] a 'quoted' word", async () => {});`,
      String.raw`it('[T-03] the user\'s word', { timeout: 5 }, () => {});`,
      "const rows = ['[T-04] a value in a list', 'b'];",
      "it('no id', () => {});",
    ].join('\n');
    expect(casesOf(text).map(({ title }) => title)).toStrictEqual([
      '[T-01] gives %s',
      "[T-02] a 'quoted' word",
      "[T-03] the user's word",
    ]);
    expect(casesOf('')).toStrictEqual([]);
    expect(retitled({ id: 'T-01', title: '[T-01] a case' })).toBe('[T-01] [regression] a case');
  });
});
