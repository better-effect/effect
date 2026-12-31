import type { ProcessEntry, WorktreeEntry } from '@better-effect/zf-ports';

const BRANCH_PREFIX = 'refs/heads/';
const MISSING_FILE: Readonly<RegExp> = Object.freeze(/does not exist|exists on disk/u);
const SPACES: Readonly<RegExp> = Object.freeze(/\s+/u);

export function linesOf(output: string): readonly string[] {
  return output.split('\n').filter((line) => line.trim() !== '');
}

export function isMissingFile(stderr: string): boolean {
  return MISSING_FILE.test(stderr);
}

export function nulListOf(output: string): readonly string[] {
  return output.split('\0').filter((each) => each !== '');
}

export function ignoredOf(output: string): readonly string[] {
  return linesOf(output)
    .filter((line) => line.startsWith('!! '))
    .map((line) => line.slice('!! '.length));
}

export function worktreesOf(output: string): readonly WorktreeEntry[] {
  const entries: WorktreeEntry[] = [];
  let current: { path: string; head: string; branch: string | undefined } | undefined;
  for (const line of output.split('\n')) {
    if (line.startsWith('worktree ')) {
      if (current !== undefined) entries.push(current);
      current = { path: line.slice('worktree '.length), head: '', branch: undefined };
    } else if (current !== undefined && line.startsWith('HEAD ')) {
      current.head = line.slice('HEAD '.length);
    } else if (current !== undefined && line.startsWith('branch ')) {
      const ref = line.slice('branch '.length);
      current.branch = ref.startsWith(BRANCH_PREFIX) ? ref.slice(BRANCH_PREFIX.length) : ref;
    }
  }
  if (current !== undefined) entries.push(current);
  return entries;
}

export function processesOf(output: string, folder: string): readonly ProcessEntry[] {
  const found: ProcessEntry[] = [];
  for (const line of output.split('\n')) {
    if (!line.endsWith(` ${folder}`) && !line.includes(` ${folder}/`)) continue;
    const [command = '', pid = ''] = line.trim().split(SPACES);
    const number = Number(pid);
    if (command !== '' && Number.isInteger(number)) found.push({ pid: number, command });
  }
  return found;
}

export function firstColumn(output: string): string | undefined {
  const first = linesOf(output)[0];
  const column = first?.split(/\s+/u)[0];
  return column === undefined || column === '' ? undefined : column;
}

export function sourceOf(refspec: string): string {
  const colon = refspec.indexOf(':');
  const source = colon === -1 ? refspec : refspec.slice(0, colon);
  return source.startsWith('+') ? source.slice(1) : source;
}
