import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { WorkerReportError } from '../errors.ts';

export const HEAD_SIZE = 65_536;
export const DIRECTORY_FIELD = Object.freeze(/"cwd":"(?<directory>(?:[^"\\]|\\.)*)"/u);
export const CODEX_DAYS = 4;
export const MILLIS_IN_DAY = 86_400_000;

function failureOf(thrown: unknown): WorkerReportError {
  return new WorkerReportError({ message: errorMessage(thrown), cause: thrown });
}

function headOf(file: string): string {
  const descriptor = openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_SIZE);
    return buffer.toString('utf8', 0, readSync(descriptor, buffer, 0, HEAD_SIZE, 0));
  } finally {
    closeSync(descriptor);
  }
}

export function directoryIn(text: string): string | undefined {
  const found = DIRECTORY_FIELD.exec(text)?.groups?.['directory'];
  return found === undefined ? undefined : found.replaceAll(String.raw`\\`, '\\');
}

function claudeFile(home: string, session: string): string | undefined {
  const projects = join(home, '.claude', 'projects');
  if (!existsSync(projects)) return undefined;
  return readdirSync(projects)
    .map((folder) => join(projects, folder, `${session}.jsonl`))
    .find((file) => existsSync(file));
}

function dayFolders(home: string, now: number): readonly string[] {
  return Array.from({ length: CODEX_DAYS }, (_, back) => {
    const [year = '', month = '', day = ''] = new Date(now - back * MILLIS_IN_DAY)
      .toISOString()
      .slice(0, 10)
      .split('-');
    return join(home, '.codex', 'sessions', year, month, day);
  });
}

function codexFile(home: string, session: string, now: number): string | undefined {
  return dayFolders(home, now)
    .filter((folder) => existsSync(folder))
    .flatMap((folder) => readdirSync(folder).map((name) => join(folder, name)))
    .find((file) => file.endsWith(`${session}.jsonl`));
}

export const SESSION_NAME = Object.freeze(/^[\w-]+$/u);

function opencodeDirectory(home: string, session: string): string | undefined {
  const file = join(home, '.local', 'share', 'opencode', 'opencode.db');
  if (!existsSync(file) || !SESSION_NAME.test(session)) return undefined;
  const found = execFileSync(
    'sqlite3',
    ['-readonly', file, `select directory from session_v2 where id = '${session}'`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  ).trim();
  return found === '' ? undefined : found;
}

function grokDirectory(home: string, session: string): string | undefined {
  const root = join(home, '.grok', 'sessions');
  if (!existsSync(root)) return undefined;
  const folder = readdirSync(root).find((name) => existsSync(join(root, name, session)));
  return folder === undefined ? undefined : decodeURIComponent(folder);
}

function fileDirectory(file: string | undefined): string | undefined {
  return file === undefined ? undefined : directoryIn(headOf(file));
}

function directoryOf(
  home: string,
  harness: string,
  session: string,
  now: number,
): string | undefined {
  if (harness === 'opencode') return opencodeDirectory(home, session);
  if (harness === 'grok') return grokDirectory(home, session);
  if (harness === 'claude') return fileDirectory(claudeFile(home, session));
  return fileDirectory(codexFile(home, session, now));
}

export function sessionDirectory(
  home: string,
  harness: string,
  session: string,
  now: number,
): string | undefined {
  const read = airlockSync(() => directoryOf(home, harness, session, now), failureOf);
  return read.kind === 'ok' ? read.value : undefined;
}
