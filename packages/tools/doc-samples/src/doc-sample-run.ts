import path from 'node:path';
import { argv } from 'node:process';
import { panic } from '@better-effect/core';
import { readPages, runSample, runTsc, withScratch } from './airlocks/doc-sample-io.ts';
import type { Scratch, ScratchOptions } from './airlocks/doc-sample-io.ts';
import { samplesOfPage } from './doc-sample-blocks.ts';
import { SAMPLE_TIMEOUT_MS, SETUP_FILE, USAGE } from './doc-sample-model.ts';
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
import { CONFIG_OPTION, docSampleSettingsOf } from './settings.ts';
import { takeOption } from '@better-effect/tools-io/options';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';

const PAGES_OPTION = '--pages';
const USAGE_EXIT = 2;

function setupProblem({ message }: ScriptIoError): SampleProblem {
  return { file: SETUP_FILE, line: 0, kind: 'setup', message };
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
  const output = runTsc(scratch);
  if (output.kind === 'defect') return panic(output.defect);
  if (output.kind === 'failure') return [setupProblem(output.error)];
  const typed = tscProblems(output.value, samples);
  if (typed.some(({ kind }) => kind === 'setup')) return typed;
  const ran = samples.flatMap((sample, index) => {
    if (sample.mode === 'fragment' || hasTypeProblem(sample, typed)) return [];
    const outcome = runSample(scratch, index, timeoutMs);
    if (outcome.kind === 'defect') return panic(outcome.defect);
    if (outcome.kind === 'failure') return [setupProblem(outcome.error)];
    return resultProblem(sample, outcome.value, timeoutMs) ?? [];
  });
  return [...typed, ...ran];
}

function scratchProblems(
  options: ScratchOptions,
  samples: readonly DocSample[],
  timeoutMs: number,
): readonly SampleProblem[] {
  if (samples.length === 0) return [];
  const checked = withScratch(options, samples, (scratch) =>
    checkSamples(scratch, samples, timeoutMs),
  );
  if (checked.kind === 'defect') return panic(checked.defect);
  if (checked.kind === 'failure') return [setupProblem(checked.error)];
  return checked.value;
}

export function runDocSamples({
  pageRoot,
  workspace,
  settings,
  timeoutMs = SAMPLE_TIMEOUT_MS,
}: DocSampleOptions): DocSampleReport {
  const pages = readPages(pageRoot, settings.pages);
  if (pages.kind === 'defect') return panic(pages.defect);
  if (pages.kind === 'failure') {
    return { pages: 0, samples: 0, problems: [setupProblem(pages.error)] };
  }
  const scans = [...pages.value].map(([file, text]) => samplesOfPage(file, text));
  const samples = scans.flatMap((scan) => scan.samples);
  const found = scans.flatMap((scan) => scan.problems);
  const checked = scratchProblems({ workspace, settings }, samples, timeoutMs);
  return {
    pages: pages.value.size,
    samples: samples.length,
    problems: sortProblems([...found, ...checked]),
  };
}

function isKnown(args: readonly string[]): boolean {
  const repeated = args.some((arg) => arg === CONFIG_OPTION || arg.startsWith(`${CONFIG_OPTION}=`));
  if (repeated) return false;
  return args.length === 0 || (args.length === 2 && args[0] === PAGES_OPTION);
}

export function main(args: readonly string[], cwd: string): number {
  const { value, rest } = takeOption(args, CONFIG_OPTION);
  const settings = docSampleSettingsOf(value, cwd);
  if (settings === undefined || !isKnown(rest)) {
    console.error(USAGE);
    return USAGE_EXIT;
  }
  const [, folder] = rest;
  const pageRoot = folder === undefined ? cwd : path.resolve(cwd, folder);
  const report = runDocSamples({ pageRoot, workspace: cwd, settings: settings.run });
  for (const problem of report.problems) console.error(formatProblem(problem));
  console.log(summaryLine(report));
  return report.problems.length === 0 ? 0 : 1;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.cwd());
}
