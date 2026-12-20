import { join } from 'node:path';

export const HEAD_SIZE = 65_536;
export const DIRECTORY_FIELD = Object.freeze(/"cwd":"(?<directory>(?:[^"\\]|\\.)*)"/u);
export const CODEX_DAYS = 4;
export const MILLIS_IN_DAY = 86_400_000;
export const SESSION_NAME = Object.freeze(/^[\w-]+$/u);

export function directoryIn(text: string): string | undefined {
  const found = DIRECTORY_FIELD.exec(text)?.groups?.['directory'];
  return found === undefined ? undefined : found.replaceAll(String.raw`\\`, '\\');
}

export function dayFolders(home: string, now: number): readonly string[] {
  return Array.from({ length: CODEX_DAYS }, (_, back) => {
    const [year = '', month = '', day = ''] = new Date(now - back * MILLIS_IN_DAY)
      .toISOString()
      .slice(0, 10)
      .split('-');
    return join(home, '.codex', 'sessions', year, month, day);
  });
}
