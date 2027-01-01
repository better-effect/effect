import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TextRun, ToolRun, Tools } from '../src/staged-checks.ts';
import { commitAll, fixtureGit, writeTree } from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';

export const LINT_SCOPE: Readonly<RegExp> = /^packages\/[^/]+\/.+\.ts$/s;
export const SETTINGS = { lintScope: LINT_SCOPE, binFolder: 'node_modules/.bin' };

export type MissingTool = 'format' | 'formatText' | 'oxlint' | 'eslint';

export interface Behaviour {
  readonly oxlint?: number;
  readonly eslint?: number;
  readonly missing?: MissingTool;
}

export interface Calls {
  readonly format: string[][];
  readonly formatText: { readonly file: string; readonly text: string }[];
  readonly oxlint: string[][];
  readonly eslint: string[][];
  readonly linted: string[];
}

export interface Fixture {
  readonly folder: string;
  readonly root: string;
  readonly environment: GitEnvironment;
}

function formatted(text: string): string {
  return `${text.replaceAll(/[ \t]+$/gm, '').replace(/\n+$/, '')}\n`;
}

function done(status: number): ToolRun {
  return { kind: 'done', status };
}

export function fakeTools(
  root: string,
  behaviour: Behaviour = {},
): { readonly tools: Tools; readonly calls: Calls } {
  const calls: Calls = {
    format: [],
    formatText: [],
    oxlint: [],
    eslint: [],
    linted: [],
  };
  const read = (files: readonly string[]): void => {
    for (const file of files) {
      const target = path.join(root, file);
      if (existsSync(target)) calls.linted.push(readFileSync(target, 'utf8'));
    }
  };
  const absent = { kind: 'missing', detail: 'spawn ENOENT' } as const;
  const tools: Tools = {
    format: async (files) => {
      calls.format.push([...files]);
      for (const file of files) {
        const target = path.join(root, file);
        if (existsSync(target)) writeFileSync(target, formatted(readFileSync(target, 'utf8')));
      }
      return Promise.resolve(behaviour.missing === 'format' ? absent : done(0));
    },
    formatText: async (file, text): Promise<TextRun> => {
      calls.formatText.push({ file, text });
      if (behaviour.missing === 'formatText') return Promise.resolve(absent);
      return Promise.resolve({ kind: 'text', text: formatted(text) });
    },
    oxlint: async (files) => {
      calls.oxlint.push([...files]);
      read(files);
      return Promise.resolve(behaviour.missing === 'oxlint' ? absent : done(behaviour.oxlint ?? 0));
    },
    eslint: async (files) => {
      calls.eslint.push([...files]);
      read(files);
      return Promise.resolve(behaviour.missing === 'eslint' ? absent : done(behaviour.eslint ?? 0));
    },
  };
  return { tools, calls };
}

export function stage(
  { root, environment }: Fixture,
  files: Readonly<Record<string, string>>,
): void {
  writeTree(root, files);
  fixtureGit(root, ['add', '--', ...Object.keys(files)], environment);
}

export function indexText({ root, environment }: Fixture, file: string): string {
  return fixtureGit(root, ['show', `:${file}`], environment);
}

export function indexEntries({ root, environment }: Fixture): string {
  return fixtureGit(root, ['ls-files', '--stage', '-z'], environment);
}

export function worktreeText({ root }: Fixture, file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

export function startMerge(
  fixture: Fixture,
  mainSide: Readonly<Record<string, string>>,
  branchSide: Readonly<Record<string, string>>,
): void {
  const { root, environment } = fixture;
  const home = fixtureGit(root, ['rev-parse', '--abbrev-ref', 'HEAD'], environment).trim();
  fixtureGit(root, ['switch', '--quiet', '--create', 'main-side'], environment);
  commitAll(root, mainSide, environment);
  fixtureGit(root, ['switch', '--quiet', home], environment);
  commitAll(root, branchSide, environment);
  fixtureGit(root, ['merge', '--no-commit', '--no-ff', 'main-side'], environment);
}

export function everyTool(calls: Calls): readonly (readonly string[])[] {
  return [
    ...calls.format,
    ...calls.formatText.map((call) => [call.file]),
    ...calls.oxlint,
    ...calls.eslint,
  ];
}

export function sorted(lists: readonly (readonly string[])[]): readonly string[] {
  return lists.flat().toSorted();
}
