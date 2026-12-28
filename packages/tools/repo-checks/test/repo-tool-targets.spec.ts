import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  checkProcessDocs,
  EXIT_PASS,
  extensionPoints,
  extensionSteps,
  layoutArgs,
  linksIn,
  placesOf,
  readProcessDocs,
  run,
} from '@better-effect/tools-process-docs';
import type { ProcessDocs, ProcessPlaces } from '@better-effect/tools-process-docs';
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

const isIn = (file: string, folders: readonly string[]): boolean =>
  folders.some((folder) => file.startsWith(`${folder}/`));

const stepsText = (next: string | undefined): string =>
  `# Task: do the steps\n\n<steps>\n\n${next === undefined ? '' : `1. \`${next}\``}\n\n</steps>\n`;

function setupText(file: string, actions: readonly string[]): string {
  const tool = `${path.basename(file, '.md')}:`;
  const keys = actions
    .filter((action) => action.startsWith(tool))
    .map((action) => action.slice(tool.length));
  return `# Setup\n\n<actions>\n\n${keys.map((key) => `- \`${key}\`: \`make\`\n`).join('')}\n</actions>\n`;
}

function withNewRepository(docs: ProcessDocs, p: ProcessPlaces): ProcessDocs {
  const kept = [...docs].filter(
    ([file]) =>
      file === p.entry || isIn(file, [p.tasks, p.routes, p.responsibilities, p.knowledge, p.setup]),
  );
  const texts = kept.map(([, text]) => text);
  const actions = new Set(
    texts.flatMap((text) =>
      [...text.matchAll(/<action>([a-z]+:[a-z-]+)<\/action>/gu)].map(([, action = '']) => action),
    ),
  );
  const steps = extensionSteps(p);
  const files = new Set([
    ...extensionPoints(p),
    ...texts.flatMap((text) => linksIn(text, p)).filter((link) => isIn(link, [p.repository])),
  ]);
  const fresh = [...files].map((file): readonly [string, string] => {
    if (steps.has(file)) return [file, stepsText(steps.get(file))];
    return [
      file,
      isIn(file, [p.repositorySetup]) ? setupText(file, [...actions]) : '# New repository\n',
    ];
  });
  return new Map([...kept, ...fresh]);
}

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

  it('[PDR-04] no suite that moved to ze-factory/support stays at its old path under tools', () => {
    const left = MOVED_SUITES.filter((suite) =>
      existsSync(path.join(REPOSITORY_ROOT, OLD_TESTS, `${suite}.spec.ts`)),
    );
    expect(left).toStrictEqual([]);
  });

  it('[PDR-3405-1] [regression] the core and the setup level with a new repository folder have no problem', () => {
    const layout = layoutArgs(RUN_ARGS)?.layout ?? { folder: '', entry: '' };
    const p = placesOf(layout);
    const docs = readProcessDocs(REPOSITORY_ROOT, layout);
    expect(docs.kind).toBe('ok');
    const checks = docs.kind === 'ok' ? checkProcessDocs(withNewRepository(docs.value, p), p) : [];
    expect(checks.flatMap((check) => check.problems)).toStrictEqual([]);
  });
});
