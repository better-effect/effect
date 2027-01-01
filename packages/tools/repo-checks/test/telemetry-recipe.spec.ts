import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { parseJSONObject, pathExists, readText } from '../../../kernel/test/support/files.ts';
import type { JSONObject } from '../../../kernel/test/support/files.ts';
import { runNode } from '../../../kernel/test/support/node-child.ts';
import type { NodeChild } from '../../../kernel/test/support/node-child.ts';
import {
  COMPILE_TIMEOUT_MS,
  compileScratch,
} from '../../../kernel/test/support/scratch-compile.ts';
import type {
  ScratchCompile,
  ScratchProject,
} from '../../../kernel/test/support/scratch-compile.ts';
import { samplesOfPage } from '../../doc-samples/test/support/doc-sample-guide.ts';
import { CHECK_TIMEOUT_MS, checkedSamples } from './support/checked-samples.ts';
import { SCAN_ROOT, sourceFiles } from './support/source-scan.ts';

const CORE_DIR = path.join(SCAN_ROOT, 'packages/core');
const PAGE_PATH = path.join(SCAN_ROOT, 'docs/recipes/telemetry.md');
const CORE_ENTRY = path.join(CORE_DIR, 'src/index.ts');
const KERNEL_ENTRY = path.join(SCAN_ROOT, 'packages/kernel/src/index.ts');
const CORE_NAME = "'@better-effect/core'";
const KERNEL_NAME = "'@better-effect/kernel'";
const HELPERS: readonly string[] = ['counted', 'timed', 'measured'];
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: path.join(CORE_DIR, 'node_modules'),
  typetestConfigPath: path.join(CORE_DIR, 'test/tsconfig.typetest.json'),
  baseConfigPath: path.join(SCAN_ROOT, 'tsconfig.base.json'),
  tscPath: path.join(SCAN_ROOT, 'node_modules/typescript/lib/tsc.js'),
};

const TYPE_PROBE = `
import { op as probeOp } from '@better-effect/core';
import type { Deps, ErrorOf, ValueOf } from '@better-effect/core';

type ProbeAttribute = string | number | boolean | (string | null | undefined)[];
interface ProbeAttributes {
  [key: string]: ProbeAttribute | undefined;
}
interface ProbeCounter {
  add(value: number, attributes?: ProbeAttributes, context?: object): void;
}
interface ProbeHistogram {
  record(value: number, attributes?: ProbeAttributes, context?: object): void;
}
type ProbeSame<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
type ProbeExpected = [{ id: string }, 'missing', { readonly db: string }];

const probeFind = probeOp<{ errors: 'missing'; deps: { readonly db: string } }>('probeFind')(
  async ({ deps, fail }) => (deps.db === '' ? fail('missing') : { id: deps.db }),
);

export function probeTypes(calls: ProbeCounter, duration: ProbeHistogram): true[] {
  const viaCounted = counted(calls, probeFind);
  const viaTimed = timed(duration, probeFind);
  const viaMeasured = measured({ calls, duration }, probeFind);
  const keptByCounted: ProbeSame<
    [ValueOf<typeof viaCounted>, ErrorOf<typeof viaCounted>, Deps<typeof viaCounted>],
    ProbeExpected
  > = true;
  const keptByTimed: ProbeSame<
    [ValueOf<typeof viaTimed>, ErrorOf<typeof viaTimed>, Deps<typeof viaTimed>],
    ProbeExpected
  > = true;
  const keptByMeasured: ProbeSame<
    [ValueOf<typeof viaMeasured>, ErrorOf<typeof viaMeasured>, Deps<typeof viaMeasured>],
    ProbeExpected
  > = true;
  return [keptByCounted, keptByTimed, keptByMeasured];
}
`;

const PROBE_SETUP = `
import { op as probeOp, run as probeRun } from '@better-effect/core';
import { fakeClock as probeClock } from '@better-effect/kernel';

const probeCounts = [];
const probeDurations = [];
const probeCounter = {
  add: (value, attributes) => void probeCounts.push([value, attributes]),
};
const probeHistogram = {
  record: (value, attributes) => void probeDurations.push([value, attributes]),
};
const probeInstruments = { calls: probeCounter, duration: probeHistogram };
const probeShow = (seen) => {
  console.log(JSON.stringify(seen));
};
`;

function sampleOfPage(): string {
  const page = pathExists(PAGE_PATH) ? readText(PAGE_PATH) : '';
  const blocks = [...page.matchAll(/^```ts[^\n]*\n([\s\S]*?)^```$/gmu)];
  expect(blocks).toHaveLength(1);
  return blocks[0]?.[1] ?? '';
}

function linked(source: string, core: string, kernel: string): string {
  return source.replaceAll(CORE_NAME, core).replaceAll(KERNEL_NAME, kernel);
}

function compileSample(source: string): ScratchCompile {
  return compileScratch(
    SCRATCH_PROJECT,
    linked(source, "'../../src/index.ts'", "'../../../kernel/src/index.ts'"),
  );
}

function runSample(source: string): NodeChild {
  const dir = mkdtempSync(path.join(tmpdir(), 'telemetry-recipe-'));
  try {
    const file = path.join(dir, 'sample.mts');
    const core = JSON.stringify(pathToFileURL(CORE_ENTRY).href);
    const kernel = JSON.stringify(pathToFileURL(KERNEL_ENTRY).href);
    writeFileSync(file, linked(source, core, kernel));
    return runNode(['--conditions=@better-effect/source', file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function observe(probe: string): JSONObject {
  const child = runSample([sampleOfPage(), PROBE_SETUP, probe].join('\n'));
  expect(child.status, child.stderr).toBe(0);
  return parseJSONObject(child.stdout.trim().split('\n').at(-1) ?? '');
}

function exportedNames(source: string): readonly string[] {
  const declared = source.matchAll(
    /^export (?:declare )?(?:async )?(?:function|const|class|interface|type) (\w+)/gmu,
  );
  const listed = source.matchAll(/^export (?:type )?\{([^}]*)\}/gmu);
  return [
    ...Array.from(declared, (match) => match[1] ?? ''),
    ...Array.from(listed, (match) => match[1] ?? '').flatMap((names) =>
      names.split(',').map((name) => name.trim().split(/\s+/u).at(-1) ?? ''),
    ),
  ];
}

describe('the telemetry recipe page', () => {
  it(
    '[TMY-01] the sample type-checks and exits with 0',
    () => {
      const sample = sampleOfPage();
      expect(compileSample(sample)).toStrictEqual({ status: 0, codes: [] });
      expect(runSample(sample).status).toBe(0);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[TMY-02] instruments with the OpenTelemetry signatures fit, and the value, error and deps types of the op stay',
    () => {
      const source = `${sampleOfPage()}\n${TYPE_PROBE}`;
      expect(compileSample(source)).toStrictEqual({ status: 0, codes: [] });
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[TMY-03] counted counts ok, failure and defect, and hands back the same value, error or defect (B-Metric-coreother03-01)', () => {
    const seen = observe(`
const probeUser = { id: 'u7' };
const probeError = { code: 'missing' };
const probeDefect = new TypeError('broken');
const probeOk = await probeRun(counted(probeCounter, probeOp('returns')(async () => probeUser)));
const probeFailure = await probeRun(
  counted(probeCounter, probeOp('fails')(async ({ fail }) => fail(probeError))),
);
const probeBroken = await probeRun(
  counted(probeCounter, probeOp('throws')(async () => { throw probeDefect; })),
);
probeShow({
  kinds: [probeOk.kind, probeFailure.kind, probeBroken.kind],
  same: [
    probeOk.value === probeUser,
    probeFailure.error === probeError,
    probeBroken.defect === probeDefect,
  ],
  counts: probeCounts,
});
`);
    expect(seen).toStrictEqual({
      kinds: ['ok', 'failure', 'defect'],
      same: [true, true, true],
      counts: [
        [1, { outcome: 'ok' }],
        [1, { outcome: 'failure' }],
        [1, { outcome: 'defect' }],
      ],
    });
  });

  it('[TMY-04] an aborted op counts as aborted, with its duration and the same reason (B-Metric-coreother03-01)', () => {
    const seen = observe(`
const probeTime = probeClock({ now: 5000 });
const probeAbort = new AbortController();
const probeReason = { why: 'halt' };
const probeRunning = probeRun(
  measured(probeInstruments, probeOp('waits')(async ({ sleep }) => sleep(1000))),
  {},
  { clock: probeTime, signal: probeAbort.signal },
);
await probeTime.advance(0);
await probeTime.advance(250);
probeAbort.abort(probeReason);
const probeEnding = await probeRunning;
probeShow({
  kind: probeEnding.kind,
  sameReason: probeEnding.reason === probeReason,
  counts: probeCounts,
  durations: probeDurations,
});
`);
    expect(seen).toStrictEqual({
      kind: 'aborted',
      sameReason: true,
      counts: [[1, { outcome: 'aborted' }]],
      durations: [[250, { outcome: 'aborted' }]],
    });
  });

  it('[B-Metric-coreother03-02] a sleep of one hour on the fake clock records one value of 3600000 ms', () => {
    const seen = observe(`
const probeTime = probeClock({ now: 5000 });
const probeRunning = probeRun(
  timed(probeHistogram, probeOp('sleeps')(async ({ sleep }) => sleep(3600000))),
  {},
  { clock: probeTime },
);
await probeTime.advance(0);
await probeTime.advance(3600000);
const probeEnding = await probeRunning;
probeShow({ kind: probeEnding.kind, durations: probeDurations });
`);
    expect(seen).toStrictEqual({ kind: 'ok', durations: [[3600000, { outcome: 'ok' }]] });
  });

  it('[TMY-06] 100 ms are recorded when the system time goes back to 0 during the op (B-Effect-coreconc01-44)', () => {
    const seen = observe(`
const probeTime = probeClock({ now: 5000 });
const probeGate = Promise.withResolvers();
const probeRunning = probeRun(
  timed(
    probeHistogram,
    probeOp('sleeps')(async ({ sleep, now }) => {
      await sleep(100);
      await probeGate.promise;
      return now();
    }),
  ),
  {},
  { clock: probeTime },
);
await probeTime.advance(0);
await probeTime.advance(100);
await probeTime.setTime(0);
probeGate.resolve();
const probeEnding = await probeRunning;
probeShow({ ending: probeEnding, durations: probeDurations });
`);
    expect(seen).toStrictEqual({
      ending: { kind: 'ok', value: 0 },
      durations: [[100, { outcome: 'ok' }]],
    });
  });

  it('[TMY-07] a clock with no monotonic reading falls back to now()', () => {
    const seen = observe(`
let probeNow = 1000;
const probeEnding = await probeRun(
  timed(
    probeHistogram,
    probeOp('moves')(async () => {
      probeNow = 1420;
      return 'moved';
    }),
  ),
  {},
  { clock: { now: () => probeNow, sleep: async () => undefined } },
);
probeShow({ ending: probeEnding, durations: probeDurations });
`);
    expect(seen).toStrictEqual({
      ending: { kind: 'ok', value: 'moved' },
      durations: [[420, { outcome: 'ok' }]],
    });
  });

  it('[TMY-08] measured runs the op once per call and writes one count and one duration', () => {
    const seen = observe(`
const probeTime = probeClock({ now: 5000 });
let probeRuns = 0;
const probeTarget = measured(
  probeInstruments,
  probeOp('counts')(async ({ sleep }) => {
    probeRuns += 1;
    const probeTurn = probeRuns;
    await sleep(probeTurn * 10);
    return probeTurn;
  }),
);
const probeBefore = probeRuns;
const probeEndings = [];
for (const ms of [10, 20]) {
  const probeRunning = probeRun(probeTarget, {}, { clock: probeTime });
  await probeTime.advance(0);
  await probeTime.advance(ms);
  probeEndings.push(await probeRunning);
}
probeShow({
  before: probeBefore,
  runs: probeRuns,
  endings: probeEndings,
  counts: probeCounts,
  durations: probeDurations,
});
`);
    expect(seen).toStrictEqual({
      before: 0,
      runs: 2,
      endings: [
        { kind: 'ok', value: 1 },
        { kind: 'ok', value: 2 },
      ],
      counts: [
        [1, { outcome: 'ok' }],
        [1, { outcome: 'ok' }],
      ],
      durations: [
        [10, { outcome: 'ok' }],
        [20, { outcome: 'ok' }],
      ],
    });
  });

  it('[TMY-09] an instrument that throws ends the op as a defect with the thrown error', () => {
    const seen = observe(`
const probeCounterError = new Error('counter');
const probeHistogramError = new Error('histogram');
const probeTarget = probeOp('returns')(async () => 'fine');
const probeByCounter = await probeRun(
  counted({ add: () => { throw probeCounterError; } }, probeTarget),
);
const probeByHistogram = await probeRun(
  timed({ record: () => { throw probeHistogramError; } }, probeTarget),
);
probeShow({
  kinds: [probeByCounter.kind, probeByHistogram.kind],
  same: [
    probeByCounter.defect === probeCounterError,
    probeByHistogram.defect === probeHistogramError,
  ],
});
`);
    expect(seen).toStrictEqual({ kinds: ['defect', 'defect'], same: [true, true] });
  });

  it('[TMY-10] [regression] no package exports counted, timed or measured', () => {
    const exported = sourceFiles()
      .filter((file) => file.startsWith('packages/'))
      .flatMap((file) =>
        exportedNames(readText(path.join(SCAN_ROOT, file))).map((name) => ({ file, name })),
      );
    expect(exported).toContainEqual({ file: 'packages/core/src/index.ts', name: 'settle' });
    expect(exported).toContainEqual({ file: 'packages/kernel/src/outcome.ts', name: 'settle' });
    expect(exported.filter(({ name }) => HELPERS.includes(name))).toStrictEqual([]);
  });

  it(
    '[TMY-5530-1] the sample compiles with the built packages and passes both lint hosts of the repository',
    () => {
      const { samples } = samplesOfPage(PAGE_PATH, readText(PAGE_PATH));
      expect(samples).toHaveLength(1);
      expect(checkedSamples(samples)).toStrictEqual({ typeErrors: '', findings: [] });
    },
    CHECK_TIMEOUT_MS,
  );
});
