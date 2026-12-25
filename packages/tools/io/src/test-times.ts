import path from 'node:path';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/core';
import { makeDirectory, writeFile } from './airlocks/io.ts';
import type { ToolIoError } from './airlocks/io.ts';
import type { Reporter, RstestConfig } from '@rstest/core';

export const TEST_TIMES_VARIABLE = 'BE_TEST_TIMES';

export interface FileTime {
  readonly file: string;
  readonly durationMs: number;
}

interface FileResult {
  readonly testPath: string;
  readonly duration?: number;
}

function byTime(a: FileTime, b: FileTime): number {
  const slower = b.durationMs - a.durationMs;
  return slower === 0 ? a.file.localeCompare(b.file) : slower;
}

export function timesOf(results: readonly FileResult[], root: string): readonly FileTime[] {
  return results
    .map((result) => ({
      file: path.relative(root, result.testPath),
      durationMs: Math.round(result.duration ?? 0),
    }))
    .toSorted((a, b) => byTime(a, b));
}

function failureText(project: string, written: SyncResult<void, ToolIoError>): string | undefined {
  if (written.kind === 'ok') return undefined;
  const why = written.kind === 'failure' ? written.error.message : written.kind;
  return `test-times: cannot write ${project}.json: ${why}`;
}

export function writeTimes(
  folder: string,
  project: string,
  root: string,
  results: readonly FileResult[],
): Op<string | undefined> {
  return op('write-times')(async () => {
    const text = `${JSON.stringify({ project, files: timesOf(results, root) }, null, 2)}\n`;
    const made = makeDirectory(folder);
    const written =
      made.kind === 'ok' ? writeFile(path.join(folder, `${project}.json`), text) : made;
    return Promise.resolve(failureText(project, written));
  });
}

export function timesReporter(folder: string, project: string, root: string): Reporter {
  return {
    flushOutputStreams: false,
    onTestRunEnd: async ({ results }) => {
      const ended = await run(writeTimes(folder, project, root, results));
      const failed = ended.kind === 'ok' ? ended.value : `test-times: ${ended.kind}`;
      if (failed !== undefined) process.stderr.write(`${failed}\n`);
    },
  };
}

export function testTimes(
  project: string,
  root: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Pick<RstestConfig, 'reporters'> {
  const folder = env[TEST_TIMES_VARIABLE]?.trim() ?? '';
  return folder === '' ? {} : { reporters: ['default', timesReporter(folder, project, root)] };
}
