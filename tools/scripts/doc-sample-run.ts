import path from 'node:path';
import { argv } from 'node:process';
import { panic } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { readPages, runSample, runTsc, withScratch } from './airlocks/doc-sample-io.ts';
import type { Scratch } from './airlocks/doc-sample-io.ts';
import { samplesOfPage } from './doc-sample-blocks.ts';
import {
  referenceLine,
  SAMPLE_PAGE_GLOBS,
  SAMPLE_TIMEOUT_MS,
  SETUP_FILE,
  USAGE,
} from './doc-sample-model.ts';
import type {
  DocSample,
  DocSampleOptions,
  DocSampleReport,
  SampleProblem,
} from './doc-sample-model.ts';
import {
  formatProblem,
  resultProblem,
  sortProblems,
  summaryLine,
  tscProblems,
} from './doc-sample-report.ts';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';

const PAGES_OPTION = '--pages';
const USAGE_EXIT = 2;

function settled<T, Empty>(
  result: SyncResult<T, ScriptIoError>,
  empty: Empty,
): readonly [T | Empty, readonly SampleProblem[]] {
  switch (result.kind) {
    case 'ok':
      return [result.value, []];
    case 'failure':
      return [empty, [{ file: SETUP_FILE, line: 0, kind: 'setup', message: result.error.message }]];
    case 'defect':
      return panic(result.defect);
    default:
      return result satisfies never;
  }
}

function hasTypeProblem(sample: DocSample, problems: readonly SampleProblem[]): boolean {
  const last = sample.line + sample.code.split('\n').length;
  return problems.some(
    ({ kind, file, line }) =>
      kind === 'type' && file === sample.page && line > sample.line && line <= last,
  );
}

function checkSamples(
  scratch: Scratch,
  samples: readonly DocSample[],
  timeoutMs: number,
): readonly SampleProblem[] {
  const [output, outputProblems] = settled(runTsc(scratch), undefined);
  if (output === undefined) return outputProblems;
  const typed = tscProblems(output, samples);
  if (typed.some(({ kind }) => kind === 'setup')) return typed;
  const ran = samples.flatMap((sample, index) => {
    if (sample.mode === 'fragment' || hasTypeProblem(sample, typed)) return [];
    const [outcome, outcomeProblems] = settled(runSample(scratch, index, timeoutMs), undefined);
    if (outcome === undefined) return outcomeProblems;
    return resultProblem(sample, outcome, timeoutMs) ?? [];
  });
  return [...typed, ...ran];
}

export function runDocSamples({
  pageRoot,
  workspace,
  timeoutMs = SAMPLE_TIMEOUT_MS,
}: DocSampleOptions): DocSampleReport {
  const [pages, listProblems] = settled(
    readPages(pageRoot, SAMPLE_PAGE_GLOBS),
    new Map<string, string>(),
  );
  const scans = [...pages].map(([file, text]) => samplesOfPage(file, text));
  const samples = scans.flatMap((scan) => scan.samples);
  const found = [...listProblems, ...scans.flatMap((scan) => scan.problems)];
  const [checked, runProblems] =
    samples.length === 0
      ? [[], []]
      : settled(
          withScratch(workspace, samples, (scratch) => checkSamples(scratch, samples, timeoutMs)),
          [],
        );
  return {
    pages: pages.size,
    samples: samples.length,
    problems: sortProblems([...found, ...checked, ...runProblems]),
    references: scans.reduce((total, scan) => total + scan.references, 0),
  };
}

export function main(args: readonly string[], cwd: string): number {
  const [option, folder] = args;
  const known = args.length === 0 || (args.length === 2 && option === PAGES_OPTION);
  if (!known) {
    console.error(USAGE);
    return USAGE_EXIT;
  }
  const pageRoot = folder === undefined ? cwd : path.resolve(cwd, folder);
  const report = runDocSamples({ pageRoot, workspace: cwd });
  for (const problem of report.problems) console.error(formatProblem(problem));
  if (report.references > 0) console.log(referenceLine(report.references));
  console.log(summaryLine(report));
  return report.problems.length === 0 ? 0 : 1;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.cwd());
}
