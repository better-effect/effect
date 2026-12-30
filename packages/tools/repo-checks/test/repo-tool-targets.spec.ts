import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  checkProcessDocs,
  EXIT_PASS,
  layoutArgs,
  placesOf,
  readProcessDocs,
  run,
} from '@better-effect/tools-process-docs';
import { nxRunArgs, REPOSITORY_ROOT } from '../src/index.ts';

const PROCESS_DOCS = 'ze-factory/support/process-docs';
const OLD_TESTS = 'tools/scripts/test';
const MOVED_SUITES: readonly string[] = [
  'pick',
  'pick-cache',
  'pick-gh',
  'process-doc',
  'process-trace',
];
const RUN_ARGS = nxRunArgs(PROCESS_DOCS);

describe('[repo-tool-targets] the process tools on the files of this repository', () => {
  it('[PDR-01] the Nx targets name the process folder and the entry of this repository', () => {
    expect(RUN_ARGS).toStrictEqual([
      '--folder',
      'ai-sdlc',
      '--entry',
      'AGENTS.md',
      '--jobs',
      'ze-factory/jobs',
    ]);
    expect(nxRunArgs(PROCESS_DOCS, 'trace')).toStrictEqual(RUN_ARGS);
  });

  it('[PDR-02] the process documents of this repository have no problem', () => {
    const layout = layoutArgs(RUN_ARGS)?.layout;
    expect(layout).toBeDefined();
    if (layout === undefined) return;
    const docs = readProcessDocs(REPOSITORY_ROOT, layout);
    expect(docs.kind).toBe('ok');
    const failed =
      docs.kind === 'ok'
        ? checkProcessDocs(docs.value, placesOf(layout)).filter(
            (check) => check.problems.length > 0,
          )
        : [];
    expect(failed).toStrictEqual([]);
  });

  it('[PDR-03] the tool with the arguments of its Nx target prints the count and passes on this repository', () => {
    expect(run(RUN_ARGS, REPOSITORY_ROOT)).toStrictEqual({
      code: EXIT_PASS,
      lines: ['process-docs: 0 problems'],
    });
  });

  it('[PDR-04] no suite that moved to ze-factory/support stays at its old path under tools', () => {
    const left = MOVED_SUITES.filter((suite) =>
      existsSync(path.join(REPOSITORY_ROOT, OLD_TESTS, `${suite}.spec.ts`)),
    );
    expect(left).toStrictEqual([]);
  });
});
