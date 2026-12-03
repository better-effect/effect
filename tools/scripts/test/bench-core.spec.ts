/*
@tools @bench @QG-09 @QS-37
Feature: regression benchmark for core ops against hand-written async (tools/scripts/bench-core.ts)
  As a maintainer
  I want our core ops measured against the same work written as plain async
  So that a change that makes core slower than its limit is seen as a number and an exit code

  Two pairs are measured: "io" reads a small file and "loop" awaits many tiny calls. S(median, spread) is one
  side of a measurement, with the median in milliseconds per sample and the spread as a share of the mean.
  A fake measure returns scripted samples per pair and call, repeats the last one, and records its calls.
  A clean fake gives io S(1.05, 0.01) against S(1, 0.01) and loop S(1.5, 0.01) against S(1, 0.01).
  The limits are 1.1 for io and 2 for loop, a spread of 0.05 or more is noisy, and a noisy pair is measured
  at most two more times. No scenario asserts a measured time.

  Scenario: [BC-01] a ratio at or under the limit passes (valid)
    Given io samples S(1.05, 0.01) and S(1, 0.01), and then S(1.1, 0.01) and S(1, 0.01)
    When each pair of samples is judged with the limit 1.1
    Then the result holds the pair "io", the ratio ours over baseline, the limit, both samples and the verdict "pass"

  Scenario: [BC-02] a ratio over the limit is over (valid)
    Given io S(1.11, 0.01) against S(1, 0.01) with the limit 1.1, and loop S(2.01, 0.01) against S(1, 0.01) with the limit 2
    When both are judged
    Then both verdicts are "over"

  Scenario: [BC-03] a spread of the limit or more is noisy, whatever the ratio (edge)
    Given a spread of exactly 0.05 on ours or on the baseline, with a ratio under or over the limit
    When the pair is judged
    Then the verdict is "noisy"
    And with spreads of 0.0499 or of 0 the verdict follows the ratio

  Scenario Outline: [BC-04] a number that cannot be judged is a RangeError (invalid)
    Given otherwise valid io samples with <broken>
    When the pair is judged
    Then a RangeError is thrown with the message "<message>"

    Examples:
      | broken                                                          | message                                                                              |
      | an ours median of 0, -1, NaN or Infinity                        | io ours: median must be a finite number above 0, got <value>; measure again          |
      | a baseline median of 0, -1, NaN or Infinity                     | io baseline: median must be a finite number above 0, got <value>; measure again      |
      | an ours spread of -0.01, NaN or Infinity                        | io ours: spread must be a finite number of 0 or more, got <value>; measure again     |
      | a baseline spread of -0.01, NaN or Infinity                     | io baseline: spread must be a finite number of 0 or more, got <value>; measure again |
      | the largest number over the smallest positive number as medians | io: ratio must be finite, got Infinity; measure again                                |

  Scenario: [BC-05] a completed task gives its median and spread (valid)
    Given a task outcome "completed" with a p50 of 2, a mean of 2 and a standard deviation of 0.04
    When it is read for the side "ours"
    Then the sample is a median of 2 and a spread of 0.02

  Scenario: [BC-06] a task that did not complete is never a sample (exceptional)
    Given a task outcome "errored" with the error "boom", and an outcome "aborted"
    When each is read for the side "ours"
    Then the first throws "benchmark task ours failed: boom"
    And the second throws "benchmark task ours did not complete (state aborted)"

  Scenario: [BC-07] a noisy pair is measured again and the clean result is kept (valid)
    Given a fake whose io result is noisy on the first call and clean on the second
    When the pair is measured with the limit 1.1 and two reruns
    Then the fake was called twice and the result is the clean one with 2 runs

  Scenario: [BC-08] a pair that stays noisy is measured three times and reported as noisy (edge)
    Given a fake that is always noisy
    When the pair is measured with two reruns
    Then the fake was called three times and the verdict is "noisy" with 3 runs

  Scenario: [BC-08] a clean pair over the limit is not measured again (edge)
    Given a clean fake whose ratio is over the limit
    When the pair is measured with two reruns
    Then the fake was called once and the verdict is "over" with 1 run

  Scenario: [BC-08] an invalid measurement is not measured again (invalid)
    Given a fake whose ours spread is Infinity
    When the pair is measured with two reruns
    Then it rejects with the RangeError of the spread after one call

  Scenario Outline: [BC-09] the command exits by the default limits and reruns (valid)
    Given a fake measure where io is <io> and loop is <loop>
    When the command runs without arguments
    Then it returns <code>
    And a noisy io pair was measured three times

    Examples:
      | io            | loop          | code |
      | at ratio 1.09 | at ratio 1.99 | 0    |
      | at ratio 1.11 | at ratio 1.5  | 1    |
      | at ratio 1.09 | at ratio 2.01 | 1    |
      | always noisy  | at ratio 1.5  | 3    |
      | always noisy  | at ratio 2.5  | 1    |

  Scenario: [BC-10] the command prints one report line per pair, io first (valid)
    Given a fake with io S(1.05, 0.01) against S(1, 0.02) and a clean loop
    When the command runs
    Then it prints "io: ours 1.050 ms, baseline 1.000 ms, ratio 1.05 (limit 1.10), spread 1.0 % / 2.0 %, runs 1: pass"
    And then "loop: ours 1.500 ms, baseline 1.000 ms, ratio 1.50 (limit 2.00), spread 1.0 % / 1.0 %, runs 1: pass"

  Scenario: [BC-10] one named pair is the only one measured and printed (valid)
    Given a clean fake
    When the command runs with "--pair io"
    Then only io was measured and no loop line is printed

  Scenario: [BC-10] the report file holds every pair (valid)
    Given a clean fake and "--out" with a path in an empty folder
    When the command runs
    Then the file parses to version 1, the Node version and one result per pair with pair, ours and baseline
      (median and spread), ratio, limit, verdict and runs

  Scenario: [BC-10] noisy pairs are written as noisy (edge)
    Given a fake whose spreads are always 0.2, and "--out"
    When the command runs
    Then it returns 3
    And the file holds both pairs with the verdict "noisy", 3 runs and all four spreads 0.2

  Scenario Outline: [BC-11] a wrong argument is named, with the valid ones (invalid)
    Given the arguments <arguments>
    When the command runs
    Then it returns 2 and the error names <named>, "--pair io|loop" and "--out <path>"

    Examples:
      | arguments   | named  |
      | --pair fast | fast   |
      | --out       | --out  |
      | --fast      | --fast |

  Scenario: [BC-11] a measure that fails is printed and nothing passes (exceptional)
    Given a measure that throws "benchmark task ours failed: boom"
    When the command runs
    Then it returns 2 and prints that message

  Scenario: [BC-11] a missing core build says how to build it (exceptional)
    Given a core file path that does not exist
    When the command runs with that core file
    Then it returns 2 with "core build not found at <path>: run pnpm nx build core"

  Scenario Outline: [BC-11] an invalid spread writes no report file (invalid)
    Given a fake whose ours spread is <value>, and "--out"
    When the command runs
    Then it returns 2 with "io ours: spread must be a finite number of 0 or more, got <value>; measure again"
    And the report file does not exist

    Examples:
      | value    |
      | Infinity |
      | NaN      |
      | -0.01    |

  Scenario: [BC-11] a core that returns a defect writes no report file (exceptional)
    Given a core file whose run resolves a result of kind "defect"
    When the command runs the io pair with that core file and "--out"
    Then it returns 2, the error contains "benchmark task ours failed: io: run returned defect, expected ok"
    And the report file does not exist

  Scenario Outline: [BC-11] a report that cannot be published is reported for this run only (exceptional)
    Given a report file that holds "old report", a clean fake, "--out" with that file, and a file system where <failure>
    When the command runs
    Then it returns 2 with "could not write <path>: <error>; this run did not publish its report"
    And the file still holds "old report"
    And <after>

    Examples:
      | failure                                           | error  | after                                           |
      | the rename rejects with EXDEV                     | EXDEV  | no temporary folder of the report is left       |
      | the write stores part of the report, then ENOSPC  | ENOSPC | no temporary folder of the report is left       |
      | creating the temporary folder rejects with EACCES | EACCES | no temporary folder is made and nothing removed |

  Scenario: [BC-11] a failed cleanup after a failed rename names the folder to remove (exceptional)
    Given a report file that holds "old report", a clean fake, and a file system where the rename rejects with EXDEV
      and the removal rejects with EBUSY
    When the command runs
    Then it returns 2 with "could not write <path>: EXDEV; this run did not publish its report; also remove <folder> by hand (EBUSY)"
    And that folder exists and the report file still holds "old report"

  Scenario: [BC-11] a failed cleanup after publishing is only a warning (exceptional)
    Given a report file that holds "old report", a clean fake, and a file system where only the removal rejects with EBUSY
    When the command runs
    Then it returns 0 and the report file holds the new report
    And the error stream holds one line "wrote <path>, but could not remove <folder> (EBUSY); remove it by hand"
    And that folder exists and holds no report

  Scenario: [BC-11] the report replaces the old file and leaves no temporary folder (valid)
    Given a report file that holds "old report", a clean fake and the default file system
    When the command runs with "--out"
    Then it returns 0, the file holds the new report and no temporary folder of the report is left

  Scenario: [BC-11] a run that fails while another waits to publish leaves the other report whole (exceptional)
    Given a report file that holds "old report" and two runs with a clean fake that write to it
    And run A waits before its rename, and run B stores part of its report and then fails with ENOSPC
    When A has reached its rename, B runs to its end, and then A goes on
    Then A returns 0 and B returns 2 with only "could not write <path>: ENOSPC; this run did not publish its report"
    And the file holds the complete report of A and the folder holds only that file

  Scenario: [BC-11] a run that publishes while another is about to fail stays published (exceptional)
    Given a report file that holds "old report" and two runs with a clean fake that write to it
    And run B stores part of its report and then waits before it fails with ENOSPC
    When B has stored that part, A runs to its end, and then B goes on
    Then A returns 0 and B returns 2 with only "could not write <path>: ENOSPC; this run did not publish its report"
    And the file holds the complete report of A and the folder holds only that file

  Scenario: [BC-12] the real core is measured against the baseline on small counts (valid)
    Given the op and run of the core package, 1000 loop calls, 5 reads, 2 samples each and an empty temporary root
    When the loop pair and then the io pair are measured
    Then every side has a finite median above 0 and a spread of 0 or more
    And the temporary root is empty afterwards

  Scenario: [BC-13] the repository wires the benchmark outside the check gate (valid)
    Given the tools project file, the root package manifest, the package manifests and the pnpm workspace file
    Then the target "bench" runs "node tools/scripts/bench-core.ts", is not cached and depends on the build of core
    And tinybench is a root development dependency from the catalog, which pins it to 6.2.5
    And no package manifest under the packages folder names tinybench
    And the check script does not run bench

  Scenario Outline: [BC-16] a result that is not the expected ok value fails the measurement (exceptional)
    Given a fake core whose run resolves the good value on every call except <calls>
    When the <pair> pair is measured on 1000 loop calls or 5 reads with 2 samples
    Then it rejects with "benchmark task ours failed: <message>"
    And the temporary root is empty afterwards

    Examples:
      | pair | calls                                   | message                                                                   |
      | loop | warm-up call 1, a failure               | loop: run returned failure, expected ok; run pnpm nx test core            |
      | loop | warm-up call 500, a defect              | loop: run returned defect, expected ok; run pnpm nx test core             |
      | loop | timed call 1500, an abort               | loop: run returned aborted, expected ok; run pnpm nx test core            |
      | loop | timed call 1500, ok without a value     | loop: run returned ok without a number value; run pnpm nx test core       |
      | loop | timed call 1500, ok with 2              | loop: run returned ok with value 2, expected 1; run pnpm nx test core     |
      | loop | timed calls 1500 and 1501, ok with 0, 2 | loop: run returned ok with value 0, expected 1; run pnpm nx test core     |
      | io   | timed call 8, a defect                  | io: run returned defect, expected ok; run pnpm nx test core               |
      | io   | timed call 8, ok with 4095              | io: run returned ok with value 4095, expected 4096; run pnpm nx test core |
      | io   | timed calls 8 and 9, ok with 4095, 4097 | io: run returned ok with value 4095, expected 4096; run pnpm nx test core |

  Scenario: [BC-17] a checked value is returned (valid)
    Given an ok result with the value 1 for loop, and the baseline value 4096 for io
    When each is checked against its expected value
    Then it is returned

  Scenario Outline: [BC-17] a wrong value is rejected on either side (invalid)
    Given <value>
    When it is checked
    Then it throws "<message>"

    Examples:
      | value                             | message                                                                 |
      | the io baseline value 4095        | io: the baseline returned 4095, expected 4096; check the benchmark file |
      | the loop baseline value 0         | loop: the baseline returned 0, expected 1; check the benchmark file     |
      | an io ok result with a text value | io: run returned ok without a number value; run pnpm nx test core       |

Unit tests are generated from this BDD description.
*/
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { version } from 'node:process';
import { op, run } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import type {
  CoreRuntime,
  Measure,
  PairName,
  PairSamples,
  ReportFiles,
  Sample,
} from '../bench-core.ts';
import {
  expectValue,
  judge,
  main,
  measureCore,
  measurePair,
  okValue,
  sampleOf,
} from '../bench-core.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const IO_BYTES = 4096;

const S = (median: number, spread: number): Sample => ({ median, spread });
/** Ours at `median` against a baseline of 1 ms, both clean. */
const at = (median: number): PairSamples => ({ ours: S(median, 0.01), baseline: S(1, 0.01) });
const noisy: PairSamples = { ours: S(1, 0.2), baseline: S(1, 0.01) };

function fake(script: Readonly<Record<PairName, readonly PairSamples[]>>): {
  readonly measure: Measure;
  readonly calls: readonly PairName[];
} {
  const calls: PairName[] = [];
  const measure: Measure = (pair) => {
    const list = script[pair];
    const seen = calls.filter((called) => called === pair).length;
    calls.push(pair);
    const next = list[Math.min(seen, list.length - 1)];
    return next === undefined
      ? Promise.reject(new Error(`no samples scripted for ${pair}`))
      : Promise.resolve(next);
  };
  return { measure, calls };
}
const cleanFake = (): ReturnType<typeof fake> => fake({ io: [at(1.05)], loop: [at(1.5)] });

/** The report that a run of the clean fake writes. */
const cleanReport = {
  version: 1,
  node: version,
  results: [
    { pair: 'io', ...at(1.05), ratio: 1.05, limit: 1.1, verdict: 'pass', runs: 1 },
    { pair: 'loop', ...at(1.5), ratio: 1.5, limit: 2, verdict: 'pass', runs: 1 },
  ],
};

let tmp = '';
let out: string[] = [];
let err: string[] = [];

const capture =
  (into: () => string[]) =>
  (...args: readonly unknown[]): void => {
    into().push(...args.map(String).join(' ').split('\n'));
  };

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), 'bench-core-'));
  out = [];
  err = [];
  rs.spyOn(console, 'log').mockImplementation(capture(() => out));
  rs.spyOn(console, 'error').mockImplementation(capture(() => err));
});
afterEach(async () => {
  rs.restoreAllMocks();
  await rm(tmp, { recursive: true, force: true });
});

const reportPath = (): string => path.join(tmp, 'r.json');
const readReport = async (): Promise<unknown> => JSON.parse(await readFile(reportPath(), 'utf8'));
const leftovers = async (): Promise<readonly string[]> =>
  (await readdir(tmp)).filter((name) => name.startsWith('.r.json-'));
const notPublished = (reason: string): string =>
  `could not write ${reportPath()}: ${reason}; this run did not publish its report`;

function thrownBy(act: () => unknown): unknown {
  try {
    act();
  } catch (error) {
    return error;
  }
  return undefined;
}
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : `not an error: ${String(error)}`;

const realFiles: ReportFiles = {
  mkdtemp: (prefix) => mkdtemp(prefix),
  writeFile: (file, data) => writeFile(file, data),
  rename: (from, to) => rename(from, to),
  rm: (file, options) => rm(file, options),
};

/** Writes the first bytes of a report and then fails, after `pause` when it is given. */
const partialWrite =
  (pause?: () => Promise<unknown>): ReportFiles['writeFile'] =>
  async (file) => {
    await writeFile(file, '{"vers');
    await pause?.();
    throw new Error('ENOSPC');
  };

const rejects = (reason: string) => (): Promise<never> => Promise.reject(new Error(reason));

/** The real file calls with the given steps replaced; removals are counted. */
function filesWith(steps: Partial<ReportFiles>): {
  readonly files: ReportFiles;
  readonly removed: readonly string[];
} {
  const removed: string[] = [];
  const merged: ReportFiles = { ...realFiles, ...steps };
  const files: ReportFiles = {
    ...merged,
    rm: (file, options) => {
      removed.push(file);
      return merged.rm(file, options);
    },
  };
  return { files, removed };
}

/** A step that tells when it is entered and then waits until it is opened. */
function gate(): {
  readonly reached: Promise<boolean>;
  readonly open: () => void;
  readonly pass: () => Promise<unknown>;
} {
  const entered = Promise.withResolvers<boolean>();
  const opened = Promise.withResolvers<boolean>();
  return {
    reached: entered.promise,
    open: () => {
      opened.resolve(true);
    },
    pass: () => {
      entered.resolve(true);
      return opened.promise;
    },
  };
}

const publish = (files?: ReportFiles): Promise<number> =>
  main(['--out', reportPath()], {
    measure: cleanFake().measure,
    ...(files === undefined ? {} : { files }),
  });

describe('judging a pair', () => {
  it('[BC-01] a ratio at or under the limit passes (valid)', () => {
    expect(judge('io', S(1.05, 0.01), S(1, 0.01), 1.1)).toMatchObject({
      pair: 'io',
      ours: S(1.05, 0.01),
      baseline: S(1, 0.01),
      ratio: 1.05,
      limit: 1.1,
      verdict: 'pass',
    });
    expect(judge('io', S(1.1, 0.01), S(1, 0.01), 1.1)).toMatchObject({
      ratio: 1.1,
      verdict: 'pass',
    });
  });

  it('[BC-02] a ratio over the limit is over (valid)', () => {
    expect(judge('io', S(1.11, 0.01), S(1, 0.01), 1.1).verdict).toBe('over');
    expect(judge('loop', S(2.01, 0.01), S(1, 0.01), 2).verdict).toBe('over');
  });

  it('[BC-03] a spread of the limit or more is noisy, whatever the ratio (edge)', () => {
    for (const median of [1, 3]) {
      expect(judge('io', S(median, 0.05), S(1, 0.01), 1.1).verdict).toBe('noisy');
      expect(judge('io', S(median, 0.01), S(1, 0.05), 1.1).verdict).toBe('noisy');
    }
    for (const spread of [0.0499, 0]) {
      expect(judge('io', S(1, spread), S(1, spread), 1.1).verdict).toBe('pass');
      expect(judge('io', S(3, spread), S(1, spread), 1.1).verdict).toBe('over');
    }
  });

  const good = S(1, 0.01);
  const broken: readonly (readonly [string, Sample, Sample, string])[] = [
    ...[0, -1, Number.NaN, Number.POSITIVE_INFINITY].flatMap((value) => {
      const bad = S(value, 0.01);
      const rest = `median must be a finite number above 0, got ${String(value)}; measure again`;
      return [
        [`ours median ${String(value)}`, bad, good, `io ours: ${rest}`] as const,
        [`baseline median ${String(value)}`, good, bad, `io baseline: ${rest}`] as const,
      ];
    }),
    ...[-0.01, Number.NaN, Number.POSITIVE_INFINITY].flatMap((value) => {
      const bad = S(1, value);
      const rest = `spread must be a finite number of 0 or more, got ${String(value)}; measure again`;
      return [
        [`ours spread ${String(value)}`, bad, good, `io ours: ${rest}`] as const,
        [`baseline spread ${String(value)}`, good, bad, `io baseline: ${rest}`] as const,
      ];
    }),
    [
      'a ratio that is not finite',
      S(Number.MAX_VALUE, 0.01),
      S(Number.MIN_VALUE, 0.01),
      'io: ratio must be finite, got Infinity; measure again',
    ],
  ];
  it.each(broken)(
    '[BC-04] a number that cannot be judged is a RangeError: %s (invalid)',
    (_case, ours, baseline, message) => {
      const error = thrownBy(() => judge('io', ours, baseline, 1.1));
      expect(error).toBeInstanceOf(RangeError);
      expect(messageOf(error)).toBe(message);
    },
  );
});

describe('reading a task outcome', () => {
  it('[BC-05] a completed task gives its median and spread (valid)', () => {
    const outcome = { state: 'completed', latency: { p50: 2, mean: 2, sd: 0.04 } };
    expect(sampleOf('ours', outcome)).toEqual(S(2, 0.02));
  });

  it('[BC-06] a task that did not complete is never a sample (exceptional)', () => {
    expect(
      messageOf(thrownBy(() => sampleOf('ours', { state: 'errored', error: new Error('boom') }))),
    ).toBe('benchmark task ours failed: boom');
    expect(messageOf(thrownBy(() => sampleOf('ours', { state: 'aborted' })))).toBe(
      'benchmark task ours did not complete (state aborted)',
    );
  });
});

describe('reruns', () => {
  it('[BC-07] a noisy pair is measured again and the clean result is kept (valid)', async () => {
    const { measure, calls } = fake({ io: [noisy, at(1.05)], loop: [] });
    expect(await measurePair('io', measure, 1.1, 2)).toMatchObject({
      pair: 'io',
      ...at(1.05),
      verdict: 'pass',
      runs: 2,
    });
    expect(calls).toEqual(['io', 'io']);
  });

  it('[BC-08] a pair that stays noisy is measured three times and reported as noisy (edge)', async () => {
    const { measure, calls } = fake({ io: [noisy], loop: [] });
    expect(await measurePair('io', measure, 1.1, 2)).toMatchObject({ verdict: 'noisy', runs: 3 });
    expect(calls).toHaveLength(3);
  });

  it('[BC-08] a clean pair over the limit is not measured again (edge)', async () => {
    const { measure, calls } = fake({ io: [at(1.5)], loop: [] });
    expect(await measurePair('io', measure, 1.1, 2)).toMatchObject({ verdict: 'over', runs: 1 });
    expect(calls).toHaveLength(1);
  });

  it('[BC-08] an invalid measurement is not measured again (invalid)', async () => {
    const endless = { ours: S(1, Number.POSITIVE_INFINITY), baseline: S(1, 0.01) };
    const { measure, calls } = fake({ io: [endless], loop: [] });
    const error = await measurePair('io', measure, 1.1, 2).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(RangeError);
    expect(messageOf(error)).toBe(
      'io ours: spread must be a finite number of 0 or more, got Infinity; measure again',
    );
    expect(calls).toHaveLength(1);
  });
});

describe('the command', () => {
  const exits: readonly (readonly [string, PairSamples, PairSamples, number, number])[] = [
    ['io 1.09 and loop 1.99', at(1.09), at(1.99), 0, 1],
    ['io 1.11 and loop 1.5', at(1.11), at(1.5), 1, 1],
    ['io 1.09 and loop 2.01', at(1.09), at(2.01), 1, 1],
    ['io noisy and loop 1.5', noisy, at(1.5), 3, 3],
    ['io noisy and loop 2.5', noisy, at(2.5), 1, 3],
  ];
  it.each(exits)(
    '[BC-09] the command exits by the default limits and reruns: %s (valid)',
    async (_case, io, loop, code, ioCalls) => {
      const { measure, calls } = fake({ io: [io], loop: [loop] });
      expect(await main([], { measure })).toBe(code);
      expect(calls.filter((pair) => pair === 'io')).toHaveLength(ioCalls);
      expect(calls.filter((pair) => pair === 'loop')).toHaveLength(1);
    },
  );

  const uneven: PairSamples = { ours: S(1.05, 0.01), baseline: S(1, 0.02) };

  it('[BC-10] the command prints one report line per pair, io first (valid)', async () => {
    const { measure } = fake({ io: [uneven], loop: [at(1.5)] });
    expect(await main([], { measure })).toBe(0);
    const io = out.indexOf(
      'io: ours 1.050 ms, baseline 1.000 ms, ratio 1.05 (limit 1.10), spread 1.0 % / 2.0 %, runs 1: pass',
    );
    const loop = out.indexOf(
      'loop: ours 1.500 ms, baseline 1.000 ms, ratio 1.50 (limit 2.00), spread 1.0 % / 1.0 %, runs 1: pass',
    );
    expect(io).toBeGreaterThanOrEqual(0);
    expect(loop).toBeGreaterThan(io);
  });

  it('[BC-10] one named pair is the only one measured and printed (valid)', async () => {
    const { measure, calls } = cleanFake();
    expect(await main(['--pair', 'io'], { measure })).toBe(0);
    expect(calls).toEqual(['io']);
    expect(out.filter((line) => line.startsWith('io: '))).toHaveLength(1);
    expect(out.filter((line) => line.startsWith('loop: '))).toEqual([]);
  });

  it('[BC-10] the report file holds every pair (valid)', async () => {
    expect(await publish()).toBe(0);
    expect(await readReport()).toEqual(cleanReport);
  });

  it('[BC-10] noisy pairs are written as noisy (edge)', async () => {
    const loud: PairSamples = { ours: S(1, 0.2), baseline: S(1, 0.2) };
    const { measure } = fake({ io: [loud], loop: [loud] });
    expect(await main(['--out', reportPath()], { measure })).toBe(3);
    const written = { ...loud, ratio: 1, verdict: 'noisy', runs: 3 };
    expect(await readReport()).toEqual({
      version: 1,
      node: version,
      results: [
        { pair: 'io', ...written, limit: 1.1 },
        { pair: 'loop', ...written, limit: 2 },
      ],
    });
  });

  const wrong: readonly (readonly [string, readonly string[], string])[] = [
    ['--pair fast', ['--pair', 'fast'], 'fast'],
    ['--out', ['--out'], '--out'],
    ['--fast', ['--fast'], '--fast'],
  ];
  it.each(wrong)(
    '[BC-11] a wrong argument is named, with the valid ones: %s (invalid)',
    async (_case, args, named) => {
      expect(await main(args, { measure: cleanFake().measure })).toBe(2);
      const printed = err.join('\n');
      expect(printed).toContain(named);
      expect(printed).toContain('--pair io|loop');
      expect(printed).toContain('--out <path>');
    },
  );

  it('[BC-11] a measure that fails is printed and nothing passes (exceptional)', async () => {
    const measure: Measure = rejects('benchmark task ours failed: boom');
    expect(await main([], { measure })).toBe(2);
    expect(err.join('\n')).toContain('benchmark task ours failed: boom');
  });

  it('[BC-11] a missing core build says how to build it (exceptional)', async () => {
    const coreFile = path.join(tmp, 'missing.js');
    expect(await main([], { coreFile })).toBe(2);
    expect(err.join('\n')).toContain(`core build not found at ${coreFile}: run pnpm nx build core`);
  });

  it.each([Number.POSITIVE_INFINITY, Number.NaN, -0.01])(
    '[BC-11] an invalid spread writes no report file: %s (invalid)',
    async (value) => {
      const bad = { ours: S(1, value), baseline: S(1, 0.01) };
      const { measure } = fake({ io: [bad], loop: [at(1.5)] });
      expect(await main(['--out', reportPath()], { measure })).toBe(2);
      expect(err.join('\n')).toContain(
        `io ours: spread must be a finite number of 0 or more, got ${String(value)}; measure again`,
      );
      expect(existsSync(reportPath())).toBe(false);
    },
  );

  it('[BC-11] a core that returns a defect writes no report file (exceptional)', async () => {
    const coreFile = path.join(tmp, 'core.mjs');
    await writeFile(
      coreFile,
      "export const op = () => (body) => body;\nexport const run = async () => ({ kind: 'defect' });\n",
    );
    expect(await main(['--pair', 'io', '--out', reportPath()], { coreFile })).toBe(2);
    expect(err.join('\n')).toContain(
      'benchmark task ours failed: io: run returned defect, expected ok',
    );
    expect(existsSync(reportPath())).toBe(false);
  });
});

describe('the report file', () => {
  const unpublished: readonly (readonly [string, Partial<ReportFiles>, string, number])[] = [
    ['the rename fails', { rename: rejects('EXDEV') }, 'EXDEV', 1],
    ['the write fails half way', { writeFile: partialWrite() }, 'ENOSPC', 1],
    ['no temporary folder can be made', { mkdtemp: rejects('EACCES') }, 'EACCES', 0],
  ];
  it.each(unpublished)(
    '[BC-11] a report that cannot be published is reported for this run only: %s (exceptional)',
    async (_case, steps, reason, removals) => {
      await writeFile(reportPath(), 'old report');
      const { files, removed } = filesWith(steps);
      expect(await publish(files)).toBe(2);
      expect(err).toContain(notPublished(reason));
      expect(await readFile(reportPath(), 'utf8')).toBe('old report');
      expect(await leftovers()).toEqual([]);
      expect(removed).toHaveLength(removals);
    },
  );

  it('[BC-11] a failed cleanup after a failed rename names the folder to remove (exceptional)', async () => {
    await writeFile(reportPath(), 'old report');
    const { files } = filesWith({ rename: rejects('EXDEV'), rm: rejects('EBUSY') });
    expect(await publish(files)).toBe(2);
    const shape =
      /^could not write .+\/r\.json: EXDEV; this run did not publish its report; also remove (.+\/\.r\.json-[^/]+) by hand \(EBUSY\)$/;
    const folders = err.flatMap((line) => shape.exec(line)?.[1] ?? []);
    expect(folders).toHaveLength(1);
    expect(existsSync(folders[0] ?? '')).toBe(true);
    expect(await readFile(reportPath(), 'utf8')).toBe('old report');
  });

  it('[BC-11] a failed cleanup after publishing is only a warning (exceptional)', async () => {
    await writeFile(reportPath(), 'old report');
    const { files } = filesWith({ rm: rejects('EBUSY') });
    expect(await publish(files)).toBe(0);
    expect(await readReport()).toEqual(cleanReport);
    expect(err).toHaveLength(1);
    const shape =
      /^wrote .+\/r\.json, but could not remove (.+\/\.r\.json-[^/]+) \(EBUSY\); remove it by hand$/;
    const folder = shape.exec(err[0] ?? '')?.[1] ?? '';
    expect(existsSync(folder)).toBe(true);
    expect(existsSync(path.join(folder, 'report.json'))).toBe(false);
  });

  it('[BC-11] the report replaces the old file and leaves no temporary folder (valid)', async () => {
    await writeFile(reportPath(), 'old report');
    expect(await publish()).toBe(0);
    expect(await readReport()).toEqual(cleanReport);
    expect(await leftovers()).toEqual([]);
  });

  it('[BC-11] a run that fails while another waits to publish leaves the other report whole (exceptional)', async () => {
    await writeFile(reportPath(), 'old report');
    const beforeRename = gate();
    const first = publish(
      filesWith({
        rename: async (from, to) => {
          await beforeRename.pass();
          await rename(from, to);
        },
      }).files,
    );
    await beforeRename.reached;
    expect(await publish(filesWith({ writeFile: partialWrite() }).files)).toBe(2);
    beforeRename.open();
    expect(await first).toBe(0);
    expect(err).toEqual([notPublished('ENOSPC')]);
    expect(await readReport()).toEqual(cleanReport);
    expect(await readdir(tmp)).toEqual(['r.json']);
  });

  it('[BC-11] a run that publishes while another is about to fail stays published (exceptional)', async () => {
    await writeFile(reportPath(), 'old report');
    const afterPart = gate();
    const second = publish(filesWith({ writeFile: partialWrite(afterPart.pass) }).files);
    await afterPart.reached;
    expect(await publish()).toBe(0);
    afterPart.open();
    expect(await second).toBe(2);
    expect(err).toEqual([notPublished('ENOSPC')]);
    expect(await readReport()).toEqual(cleanReport);
    expect(await readdir(tmp)).toEqual(['r.json']);
  });
});

const small = { loopOps: 1000, loopSamples: 2, ioReads: 5, ioSamples: 2 };

describe('real measurement', () => {
  it('[BC-12] the real core is measured against the baseline on small counts (valid)', async () => {
    const measure = measureCore({ core: { op, run }, ...small, tmpRoot: tmp });
    for (const pair of ['loop', 'io'] as const) {
      const { ours, baseline } = await measure(pair);
      for (const side of [ours, baseline]) {
        expect(Number.isFinite(side.median)).toBe(true);
        expect(side.median).toBeGreaterThan(0);
        expect(Number.isFinite(side.spread)).toBe(true);
        expect(side.spread).toBeGreaterThanOrEqual(0);
      }
    }
    expect(await readdir(tmp)).toEqual([]);
  });
});

type Outcome = Awaited<ReturnType<CoreRuntime['run']>>;

/** A core whose every run is a good result, except the calls `others` lists by number. */
function faulty(good: number, others: Readonly<Record<number, Outcome>>): CoreRuntime {
  let call = 0;
  return {
    op: () => (body) => body,
    run: () => {
      call += 1;
      return Promise.resolve(others[call] ?? { kind: 'ok', value: good });
    },
  };
}

describe('a failed result is never a measurement', () => {
  const ok = (value: unknown): Outcome => ({ kind: 'ok', value });
  const ending = 'expected ok; run pnpm nx test core';
  const wrongValue = (pair: PairName, value: number, expected: number): string =>
    `${pair}: run returned ok with value ${String(value)}, expected ${String(expected)}; run pnpm nx test core`;
  const faults: readonly (readonly [string, PairName, Record<number, Outcome>, string])[] = [
    [
      'a warm-up failure',
      'loop',
      { 1: { kind: 'failure' } },
      `loop: run returned failure, ${ending}`,
    ],
    [
      'a warm-up defect',
      'loop',
      { 500: { kind: 'defect' } },
      `loop: run returned defect, ${ending}`,
    ],
    [
      'a timed abort',
      'loop',
      { 1500: { kind: 'aborted' } },
      `loop: run returned aborted, ${ending}`,
    ],
    [
      'ok without a value',
      'loop',
      { 1500: { kind: 'ok' } },
      'loop: run returned ok without a number value; run pnpm nx test core',
    ],
    ['ok with a wrong value', 'loop', { 1500: ok(2) }, wrongValue('loop', 2, 1)],
    [
      'two wrong values, right total',
      'loop',
      { 1500: ok(0), 1501: ok(2) },
      wrongValue('loop', 0, 1),
    ],
    ['a timed defect', 'io', { 8: { kind: 'defect' } }, `io: run returned defect, ${ending}`],
    ['a short read', 'io', { 8: ok(4095) }, wrongValue('io', 4095, IO_BYTES)],
    [
      'two wrong reads, right total',
      'io',
      { 8: ok(4095), 9: ok(4097) },
      wrongValue('io', 4095, IO_BYTES),
    ],
  ];
  it.each(faults)(
    '[BC-16] a result that is not the expected ok value fails the measurement: %s (exceptional)',
    async (_case, pair, others, message) => {
      const core = faulty(pair === 'loop' ? 1 : IO_BYTES, others);
      const error = await (async () => measureCore({ core, ...small, tmpRoot: tmp })(pair))().then(
        () => undefined,
        (reason: unknown) => reason,
      );
      expect(messageOf(error)).toBe(`benchmark task ours failed: ${message}`);
      expect(await readdir(tmp)).toEqual([]);
    },
  );

  it('[BC-17] a checked value is returned (valid)', () => {
    expect(okValue('loop', ok(1), 1)).toBe(1);
    expect(expectValue('io', IO_BYTES, IO_BYTES)).toBe(IO_BYTES);
  });

  const refused: readonly (readonly [string, () => unknown, string])[] = [
    [
      'a baseline read that is short',
      () => expectValue('io', 4095, IO_BYTES),
      'io: the baseline returned 4095, expected 4096; check the benchmark file',
    ],
    [
      'a baseline loop value of 0',
      () => expectValue('loop', 0, 1),
      'loop: the baseline returned 0, expected 1; check the benchmark file',
    ],
    [
      'a text instead of a number',
      () => okValue('io', ok('4096'), IO_BYTES),
      'io: run returned ok without a number value; run pnpm nx test core',
    ],
  ];
  it.each(refused)(
    '[BC-17] a wrong value is rejected on either side: %s (invalid)',
    (_case, act, message) => {
      expect(messageOf(thrownBy(act))).toBe(message);
    },
  );
});

interface Target {
  readonly executor?: string;
  readonly command?: string;
  readonly cache?: boolean;
  readonly dependsOn?: unknown;
  readonly options?: { readonly command?: string };
}
interface Manifest {
  readonly scripts?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
}

const repoText = (file: string): Promise<string> => readFile(path.join(REPO_ROOT, file), 'utf8');

async function benchTarget(): Promise<Target> {
  const project = JSON.parse(await repoText('tools/project.json')) as {
    readonly targets: Readonly<Record<string, Target>>;
  };
  const { options, command, ...rest } = project.targets['bench'] ?? {};
  return { ...rest, command: options?.command ?? command ?? 'no bench command' };
}

/** The manifests under the packages folder that name tinybench, with how many were read. */
async function namingTinybench(): Promise<{ readonly read: number; readonly naming: string[] }> {
  const manifests = (await readdir(path.join(REPO_ROOT, 'packages')))
    .map((name) => `packages/${name}/package.json`)
    .filter((file) => existsSync(path.join(REPO_ROOT, file)));
  const texts = await Promise.all(manifests.map(repoText));
  return {
    read: manifests.length,
    naming: manifests.filter((_file, index) => texts[index]?.includes('tinybench') === true),
  };
}

describe('repository wiring', () => {
  it('[BC-13] the repository wires the benchmark outside the check gate (valid)', async () => {
    expect(await benchTarget()).toMatchObject({
      command: 'node tools/scripts/bench-core.ts',
      cache: false,
      dependsOn: [{ projects: ['core'], target: 'build' }],
    });

    const root = JSON.parse(await repoText('package.json')) as Manifest;
    expect(root.devDependencies).toMatchObject({ tinybench: 'catalog:' });
    const check = root.scripts?.['check'] ?? '';
    expect(check).toContain('run-many');
    expect(check).not.toMatch(/\bbench\b/);
    const catalog = /^\s+tinybench:\s*(\S+)$/m.exec(await repoText('pnpm-workspace.yaml'));
    expect(catalog?.[1]).toBe('6.2.5');

    const found = await namingTinybench();
    expect(found.read).toBeGreaterThan(0);
    expect(found.naming).toEqual([]);
  });
});
