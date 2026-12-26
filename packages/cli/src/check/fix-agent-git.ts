import { join } from 'node:path';
import type { FileChange } from '../polish.ts';
import type { Ports } from '../ports.ts';

export interface GitOutcome {
  readonly ok: boolean;
  readonly out: string;
  readonly cause: string;
}

export interface ChangedEntry {
  readonly file: string;
  readonly startMode: string;
  readonly mode: string;
}

export interface Snapshot {
  readonly tree: string;
  readonly entries: readonly ChangedEntry[];
}

export interface Publication {
  readonly published: boolean;
  readonly line?: string;
}

export const DELETED_MODE = '000000';
const LINK_MODE = '120000';
const GITLINK_MODE = '160000';
const NODE_MODULES = 'node_modules';
export const READ_CONCURRENCY = 8;
const REASON_PREFIXES: readonly string[] = Object.freeze(['fatal:', 'error:']);

export const UNREADABLE_MODES: readonly string[] = Object.freeze([LINK_MODE, GITLINK_MODE]);

function reasonLine(stderr: string): string {
  const lines = stderr.split('\n').map((line) => line.trim());
  const reason = lines.find((line) => REASON_PREFIXES.some((prefix) => line.startsWith(prefix)));
  return reason ?? lines[0] ?? '';
}

export async function gitRun(
  ports: Ports,
  cwd: string,
  args: readonly string[],
): Promise<GitOutcome> {
  const result = await ports.exec.run('git', args, cwd);
  const stderrLine = reasonLine(result.stderr);
  const cause =
    stderrLine === '' ? `git ${args[0] ?? ''} exited with code ${String(result.code)}` : stderrLine;
  return { ok: result.code === 0, out: result.stdout, cause };
}

export async function commitFiles(
  ports: Ports,
  cwd: string,
  files: readonly string[],
  message: string,
): Promise<GitOutcome> {
  const added = await gitRun(ports, cwd, ['add', '--', ...files]);
  if (!added.ok) return added;
  return gitRun(ports, cwd, ['commit', '-q', '-m', message, '--', ...files]);
}

export async function addCheckout(
  ports: Ports,
  cwd: string,
  dir: string,
  start: string,
): Promise<GitOutcome> {
  return gitRun(ports, cwd, ['worktree', 'add', '--detach', dir, start]);
}

export async function removeCheckout(ports: Ports, cwd: string, dir: string): Promise<void> {
  await gitRun(ports, cwd, ['worktree', 'remove', '--force', dir]);
  await ports.fs.remove(dir);
  await gitRun(ports, cwd, ['worktree', 'prune']);
}

function entriesOf(raw: string): readonly ChangedEntry[] {
  const tokens = raw.split('\0');
  const entries: ChangedEntry[] = [];
  for (let at = 0; at + 1 < tokens.length; at += 2) {
    const [startMode = '', mode = ''] = (tokens[at] ?? '').replace(/^:/u, '').split(' ');
    entries.push({ file: tokens[at + 1] ?? '', startMode, mode });
  }
  return entries;
}

export async function snapshotOf(
  ports: Ports,
  dir: string,
  start: string,
): Promise<Snapshot | GitOutcome> {
  const steps: readonly (readonly string[])[] = [
    ['add', '-A'],
    ['reset', '-q', start, '--', NODE_MODULES],
  ];
  for (const args of steps) {
    const done = await gitRun(ports, dir, args);
    if (!done.ok) return done;
  }
  const written = await gitRun(ports, dir, ['write-tree']);
  if (!written.ok) return written;
  const tree = written.out.trim();
  const changed = await gitRun(ports, dir, [
    'diff-tree',
    '-r',
    '--raw',
    '--no-renames',
    '-z',
    start,
    tree,
  ]);
  return changed.ok ? { tree, entries: entriesOf(changed.out) } : changed;
}

export async function blobText(
  ports: Ports,
  dir: string,
  revision: string,
  file: string,
): Promise<GitOutcome> {
  return gitRun(ports, dir, ['cat-file', 'blob', `${revision}:${file}`]);
}

export async function blobDiff(
  ports: Ports,
  dir: string,
  range: { readonly start: string; readonly tree: string },
  file: string,
): Promise<GitOutcome> {
  return gitRun(ports, dir, [
    'diff',
    '--unified=0',
    '--inter-hunk-context=0',
    '--diff-algorithm=histogram',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--text',
    `${range.start}:${file}`,
    `${range.tree}:${file}`,
  ]);
}

export function isSnapshot(value: Snapshot | GitOutcome): value is Snapshot {
  return 'tree' in value;
}

export async function changesOf(
  ports: Ports,
  dir: string,
  start: string,
  entries: readonly ChangedEntry[],
): Promise<readonly FileChange[]> {
  const changes: FileChange[] = [];
  for (let from = 0; from < entries.length; from += READ_CONCURRENCY) {
    const group = entries.slice(from, from + READ_CONCURRENCY);
    changes.push(
      ...(await Promise.all(
        group.map(async ({ file, mode }): Promise<FileChange> => {
          const [before, after] = await Promise.all([
            gitRun(ports, dir, ['show', `${start}:${file}`]),
            mode === DELETED_MODE ? undefined : ports.fs.readText(join(dir, file)),
          ]);
          return { file, before: before.ok ? before.out : undefined, after };
        }),
      )),
    );
  }
  return changes;
}

const applied = (cause: string, batch: number): string =>
  `check --fix: could not apply batch ${String(batch)}: ${cause}; the batch was not applied`;

const notCommitted = (cause: string, batch: number): string =>
  `check --fix: batch ${String(batch)} is in the working tree but not committed: ${cause}; see git status`;

async function restoreLive(
  ports: Ports,
  cwd: string,
  commit: string,
  start: string,
): Promise<GitOutcome> {
  return gitRun(ports, cwd, ['read-tree', '-m', '-u', commit, start]);
}

export async function publishTree(
  ports: Ports,
  cwd: string,
  input: {
    readonly tree: string;
    readonly start: string;
    readonly message: string;
    readonly batch: number;
  },
): Promise<Publication & { readonly commit?: string }> {
  const { tree, start, message, batch } = input;
  const made = await gitRun(ports, cwd, ['commit-tree', tree, '-p', start, '-m', message]);
  if (!made.ok) return { published: false, line: applied(made.cause, batch) };
  const commit = made.out.trim();
  const merged = await gitRun(ports, cwd, ['read-tree', '-m', '-u', start, commit]);
  if (!merged.ok) return { published: false, line: applied(merged.cause, batch) };
  const moved = await gitRun(ports, cwd, ['update-ref', '-m', message, 'HEAD', commit, start]);
  if (moved.ok) return { published: true, commit };
  const restored = await restoreLive(ports, cwd, commit, start);
  const line = restored.ok
    ? `check --fix: could not commit batch ${String(batch)}: ${moved.cause}; the batch was not applied`
    : notCommitted(moved.cause, batch);
  return { published: false, line };
}

export async function rollBackTree(
  ports: Ports,
  cwd: string,
  input: { readonly commit: string; readonly start: string; readonly batch: number },
): Promise<string | undefined> {
  const { commit, start, batch } = input;
  const moved = await gitRun(ports, cwd, ['update-ref', 'HEAD', start, commit]);
  if (!moved.ok) {
    return `check --fix: batch ${String(batch)} made no progress and is still committed: ${moved.cause}; see git log`;
  }
  const restored = await restoreLive(ports, cwd, commit, start);
  return restored.ok ? undefined : notCommitted(restored.cause, batch);
}
