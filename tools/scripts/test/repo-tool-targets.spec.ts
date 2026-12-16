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
} from '../../../packages/ai-sdlc/tools/process-docs/src/index.ts';
import {
  check as checkExceptionLists,
  configOf,
  knownLists,
  knownScripts,
  run as runExceptionLists,
} from '../../../packages/tools/exception-lists/src/index.ts';
import { flagValue, nxRunArgs, REPOSITORY_ROOT } from './support/nx-run-args.ts';

const PROCESS_DOCS = 'packages/ai-sdlc/tools/process-docs';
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
    expect(RUN_ARGS).toStrictEqual(['--folder', 'ai-sdlc', '--entry', 'AGENTS.md']);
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

  it('[PDR-04] no suite that moved to packages/ai-sdlc/tools stays at its old path under tools', () => {
    const left = MOVED_SUITES.filter((suite) =>
      existsSync(path.join(REPOSITORY_ROOT, OLD_TESTS, `${suite}.spec.ts`)),
    );
    expect(left).toStrictEqual([]);
  });
});

const EXCEPTION_LISTS = 'packages/tools/exception-lists';
const GATE_ARGS = nxRunArgs(EXCEPTION_LISTS);
const REMOVED_BY = Object.freeze(/^#\d+$/u);

describe('[repo-tool-targets] the exception-lists gate on this repository', () => {
  it('[RTT-01] with the arguments of its Nx target, every list is known, every known list exists and no script is new', () => {
    const config = configOf(GATE_ARGS);
    expect(config).toBeDefined();
    if (config === undefined) return;
    expect(checkExceptionLists(REPOSITORY_ROOT, config)).toEqual([]);
    expect(runExceptionLists(GATE_ARGS, REPOSITORY_ROOT)).toBe(0);
  });

  it('[RTT-02] the known lists hold an issue number for every entry and no entry twice', () => {
    const config = configOf(GATE_ARGS);
    const lists = config === undefined ? [] : knownLists(REPOSITORY_ROOT, config);
    expect(lists.length).toBeGreaterThan(0);
    expect(lists.every((list) => REMOVED_BY.test(list.removedBy))).toBe(true);
    const keys = lists.map((list) => [list.file, list.name, list.rule ?? ''].join('|'));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('[RTT-03] the known scripts are sorted, have no entry twice and name only files under the scripts folder', () => {
    const config = configOf(GATE_ARGS);
    const list = config === undefined ? [] : knownScripts(REPOSITORY_ROOT, config);
    const folder = flagValue(GATE_ARGS, '--scripts');
    expect(list.length).toBeGreaterThan(0);
    expect(list).toEqual([...list].toSorted());
    expect(new Set(list).size).toBe(list.length);
    expect(list.every((file) => file.startsWith(`${folder}/`))).toBe(true);
  });
});
