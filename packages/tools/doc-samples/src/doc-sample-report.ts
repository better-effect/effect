import { notImplemented } from '@better-effect/kernel';
import type { DocSample, DocSampleReport, SampleProblem, SampleRun } from './doc-sample-model.ts';

export const tscProblems: (
  output: string,
  samples: readonly DocSample[],
) => readonly SampleProblem[] = notImplemented;

export const resultProblem: (
  sample: DocSample,
  run: SampleRun,
  timeoutMs: number,
) => SampleProblem | undefined = notImplemented;

export const sortProblems: (problems: readonly SampleProblem[]) => readonly SampleProblem[] =
  notImplemented;

export const formatProblem: (problem: SampleProblem) => string = notImplemented;

export const summaryLine: (report: DocSampleReport) => string = notImplemented;
