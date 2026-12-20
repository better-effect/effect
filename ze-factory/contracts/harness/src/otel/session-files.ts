export const HEAD_SIZE = 65_536;
export const SESSION_NAME: Readonly<RegExp> = Object.freeze(/^[\w-]+$/u);

const DIRECTORY_FIELD: Readonly<RegExp> = Object.freeze(/"cwd":"(?<directory>(?:[^"\\]|\\.)*)"/u);

export interface SessionFiles {
  readonly exists: (path: string) => boolean;
  readonly list: (folder: string) => readonly string[];
  readonly head: (file: string) => string;
  readonly queryDirectory: (database: string, sql: string) => string | undefined;
}

export type SessionDirectory = (
  files: SessionFiles,
  home: string,
  session: string,
  now: number,
) => string | undefined;

export function directoryIn(text: string): string | undefined {
  const found = DIRECTORY_FIELD.exec(text)?.groups?.['directory'];
  return found === undefined ? undefined : found.replaceAll(String.raw`\\`, '\\');
}

export function headDirectory(files: SessionFiles, file: string | undefined): string | undefined {
  return file === undefined ? undefined : directoryIn(files.head(file));
}
