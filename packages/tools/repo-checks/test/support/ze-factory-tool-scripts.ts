import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import type { Dirent } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import { isolatedGitEnvironment } from '@better-effect/tools-test-support/isolated-git';
import { REPOSITORY_ROOT } from '../../src/index.ts';
import { readSource } from './ze-factory-scan.ts';
import { ZE_FACTORY_ROOT } from './ze-factory-tags.ts';

export const SCRIPTS_FOLDER = 'tools/scripts';
export const BASE_REF = 'origin/main';

const SKIPPED_FOLDERS: readonly string[] = Object.freeze(['node_modules', 'out-tsc', 'dist']);

export const SAMPLE_FILES: readonly string[] = Object.freeze([
  'apps/cli/test/setup-otel-uninstall.spec.ts',
  'domain/gates/test/gate-red-check.spec.ts',
  'domain/gates/test/gate-spec-parse.spec.ts',
  'domain/gates/test/gate-tool-refused.spec.ts',
  'domain/gates/test/support/gate-logs.ts',
  'domain/work-order/test/measure-kit.spec.ts',
  'harnesses/codex/test/codex-otel.spec.ts',
  'harnesses/grok/test/setup-grok.spec.ts',
]);

export type AddedFiles =
  | { readonly kind: 'ok'; readonly files: readonly string[] }
  | { readonly kind: 'no-base'; readonly reason: string };

type GitRead =
  | { readonly kind: 'ok'; readonly lines: readonly string[] }
  | { readonly kind: 'failed' };

function entriesOf(folder: string): readonly Dirent[] {
  const listed = settleSync(() => readdirSync(folder, { withFileTypes: true }));
  return listed.kind === 'ok' ? listed.value : [];
}

export function filesOf(root: string = ZE_FACTORY_ROOT, relative = ''): readonly string[] {
  return entriesOf(path.join(root, relative)).flatMap((entry) => {
    const next = relative === '' ? entry.name : `${relative}/${entry.name}`;
    if (SKIPPED_FOLDERS.includes(entry.name)) return [];
    return entry.isDirectory() ? filesOf(root, next) : [next];
  });
}

function inTestFolder(file: string): boolean {
  return file.split('/').slice(0, -1).includes('test');
}

export function toolScriptProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  return filesOf(root)
    .toSorted()
    .flatMap((file) => {
      const source = readSource(root, file);
      if (source.kind === 'unreadable') return [`ze-factory/${file}: the file cannot be read`];
      if (!source.text.includes(SCRIPTS_FOLDER)) return [];
      return inTestFolder(file) && SAMPLE_FILES.includes(file)
        ? []
        : [`ze-factory/${file}: names a path under ${SCRIPTS_FOLDER}`];
    });
}

function gitRead(root: string, args: readonly string[]): GitRead {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: isolatedGitEnvironment(tmpdir()),
  });
  return result.status === 0
    ? { kind: 'ok', lines: result.stdout.split('\n').filter((line) => line !== '') }
    : { kind: 'failed' };
}

export function addedScriptFiles(
  root: string = REPOSITORY_ROOT,
  base: string = BASE_REF,
): AddedFiles {
  const fork = gitRead(root, ['merge-base', base, 'HEAD']);
  const [forkSha = ''] = fork.kind === 'ok' ? fork.lines : [];
  const before = gitRead(root, ['ls-tree', '-r', '--name-only', forkSha, '--', SCRIPTS_FOLDER]);
  const now = gitRead(root, [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    SCRIPTS_FOLDER,
  ]);
  if (fork.kind !== 'ok' || forkSha === '' || before.kind !== 'ok' || now.kind !== 'ok')
    return { kind: 'no-base', reason: `${base} is not a ref that this clone holds` };
  const known = new Set(before.lines);
  return {
    kind: 'ok',
    files: [...new Set(now.lines)].filter((file) => !known.has(file)).toSorted(),
  };
}

export function addedScriptProblems(
  root: string = REPOSITORY_ROOT,
  base: string = BASE_REF,
): readonly string[] {
  const added = addedScriptFiles(root, base);
  return added.kind === 'no-base'
    ? [added.reason]
    : added.files.map(
        (file) => `${file}: ${base} does not have this file; add no file under ${SCRIPTS_FOLDER}`,
      );
}
