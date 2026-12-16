import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import type { Dirent, Stats } from 'node:fs';
import path from 'node:path';
import { airlockSync, err, NamedError, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';

export class ToolIoError extends NamedError('ToolIoError')<{
  readonly message: string;
  readonly code?: string | undefined;
  readonly cause?: unknown;
}> {}

export type EntryKind = 'file' | 'directory' | 'link' | 'missing';

export interface DirectoryEntry {
  readonly name: string;
  readonly kind: EntryKind;
}

export const MISSING_CODE = 'ENOENT';
export const NOT_DIRECTORY_CODE = 'ENOTDIR';
export const GIT_OUTPUT_LIMIT = 268_435_456;
export const REPOSITORY_LOCAL_VARIABLES: readonly string[] = Object.freeze([
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_CONFIG',
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_PARAMETERS',
  'GIT_DIR',
  'GIT_GRAFT_FILE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_OBJECT_DIRECTORY',
  'GIT_PREFIX',
  'GIT_REPLACE_REF_BASE',
  'GIT_SHALLOW_FILE',
  'GIT_WORK_TREE',
]);

const INJECTED_CONFIG: Readonly<RegExp> = Object.freeze(/^GIT_CONFIG_(?:KEY|VALUE)_\d+$/);

type Answer<A> = SyncResult<A, ToolIoError>;

function attempt<A>(call: () => A, message: (thrown: unknown) => string = errorMessage): Answer<A> {
  return airlockSync(
    call,
    (thrown) =>
      new ToolIoError({ message: message(thrown), code: errorCode(thrown), cause: thrown }),
  );
}

function ownCheckoutEnvironment(): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(
    ([name]) => !REPOSITORY_LOCAL_VARIABLES.includes(name) && !INJECTED_CONFIG.test(name),
  );
  return Object.fromEntries(kept);
}

function kindOfEntry(entry: Dirent | Stats): EntryKind {
  if (entry.isSymbolicLink()) return 'link';
  if (entry.isDirectory()) return 'directory';
  return entry.isFile() ? 'file' : 'missing';
}

function kindAt(target: string, follow: boolean): EntryKind {
  const parent = statSync(path.dirname(target), { throwIfNoEntry: false });
  if (parent?.isDirectory() !== true) return 'missing';
  const found = follow
    ? statSync(target, { throwIfNoEntry: false })
    : lstatSync(target, { throwIfNoEntry: false });
  return found === undefined ? 'missing' : kindOfEntry(found);
}

function entriesIn(folder: string): readonly DirectoryEntry[] {
  return readdirSync(folder, { withFileTypes: true }).map((entry) => ({
    name: entry.name,
    kind: kindOfEntry(entry),
  }));
}

export function readBytes(file: string): Answer<Buffer> {
  return attempt(() => readFileSync(file));
}

export function readText(file: string): Answer<string> {
  return attempt(() => readFileSync(file, 'utf8'));
}

export function parseJson(text: string, message?: string): Answer<unknown> {
  return attempt(
    (): unknown => JSON.parse(text),
    (thrown) => message ?? errorMessage(thrown),
  );
}

export function readJsonFile(file: string): Answer<unknown> {
  const text = readText(file);
  return text.kind === 'ok' ? parseJson(text.value) : text;
}

export function writeFile(file: string, content: string | Uint8Array): Answer<void> {
  return attempt(() => {
    writeFileSync(file, content);
  });
}

export function removePath(target: string, recursive = false): Answer<void> {
  return attempt(() => {
    rmSync(target, { recursive, force: true });
  });
}

export function makeDirectory(folder: string): Answer<void> {
  return attempt(() => {
    mkdirSync(folder, { recursive: true });
  });
}

export function realPath(target: string): Answer<string> {
  return attempt(() => realpathSync(target));
}

export function entryKind(target: string, follow = false): Answer<EntryKind> {
  return attempt(() => kindAt(target, follow));
}

export function pathExists(target: string): boolean {
  const kind = entryKind(target, true);
  return kind.kind === 'ok' && kind.value !== 'missing';
}

export function listEntries(folder: string): Answer<readonly DirectoryEntry[]> {
  const listed = attempt(() => entriesIn(folder));
  if (listed.kind !== 'failure') return listed;
  if (listed.error.code === MISSING_CODE) return ok([]);
  if (listed.error.code !== NOT_DIRECTORY_CODE) return listed;
  const there = attempt(() => existsSync(folder));
  if (there.kind !== 'ok') return there;
  return there.value ? listed : ok([]);
}

export function git(cwd: string, args: readonly string[], input = ''): Answer<Buffer> {
  return attempt(() =>
    execFileSync('git', ['-C', cwd, '--literal-pathspecs', ...args], {
      input,
      stdio: 'pipe',
      maxBuffer: GIT_OUTPUT_LIMIT,
      env: ownCheckoutEnvironment(),
    }),
  );
}

export function mapIoError<A, E>(
  result: Answer<A>,
  toError: (error: ToolIoError) => E,
): SyncResult<A, E> {
  return result.kind === 'failure' ? err(toError(result.error)) : result;
}
