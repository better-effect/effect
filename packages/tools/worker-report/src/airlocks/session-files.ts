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

export function sessionDirectory(
  home: string,
  harness: string,
  session: string,
  now: number,
): string | undefined {
  const read = airlockSync(() => {
    const file = harness === 'claude' ? claudeFile(home, session) : codexFile(home, session, now);
    return file === undefined ? undefined : directoryIn(headOf(file));
  }, failureOf);
  return read.kind === 'ok' ? read.value : undefined;
}
