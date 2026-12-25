import type { Rule } from 'eslint';
import ts from 'typescript';
import { matchesGlob } from 'node:path';
import { siteLinter } from './fix-sites.ts';
import type { TextEdit } from './fix-sites.ts';

type ProgramServices = { readonly program?: ts.Program };

export async function programOf(
  cwd: string,
  file: string,
  text: string,
): Promise<ts.Program | undefined> {
  let program: ts.Program | undefined;
  const rule: Rule.RuleModule = {
    create(context) {
      const services = (
        context.sourceCode as typeof context.sourceCode & {
          readonly parserServices?: ProgramServices;
        }
      ).parserServices;
      program = services?.program;
      return {};
    },
  };
  const eslint = siteLinter(cwd, {
    typed: true,
    plugins: { 'be-program': { rules: { capture: rule } } },
    rules: { 'be-program/capture': 'error' },
  });
  await eslint.lintText(text, { filePath: `${cwd}/${file}` });
  return program;
}

export interface TypeError {
  readonly code: number;
  readonly message: string;
  readonly start: number;
  readonly length: number;
  readonly file: string;
}

function errors(program: ts.Program): readonly TypeError[] {
  return ts.getPreEmitDiagnostics(program).flatMap((diagnostic) => {
    const file = diagnostic.file;
    if (file === undefined || diagnostic.start === undefined) return [];
    return [
      {
        code: diagnostic.code,
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
        start: diagnostic.start,
        length: diagnostic.length ?? 0,
        file: file.fileName,
      },
    ];
  });
}

export function errorsOf(
  program: ts.Program,
  texts: ReadonlyMap<string, string>,
  addedModule?: string,
): readonly TypeError[] {
  const host = ts.createCompilerHost(program.getCompilerOptions());
  const originalRead = host.readFile.bind(host);
  const originalExists = host.fileExists.bind(host);
  const originalGetSource = host.getSourceFile.bind(host);
  const normalized = new Map([...texts].map(([file, text]) => [ts.sys.resolvePath(file), text]));
  host.readFile = (file) => normalized.get(ts.sys.resolvePath(file)) ?? originalRead(file);
  host.fileExists = (file) => normalized.has(ts.sys.resolvePath(file)) || originalExists(file);
  host.getSourceFile = (file, languageVersion, onError, shouldCreateNewSourceFile) => {
    const text = normalized.get(ts.sys.resolvePath(file));
    return text === undefined
      ? originalGetSource(file, languageVersion, onError, shouldCreateNewSourceFile)
      : ts.createSourceFile(file, text, languageVersion);
  };
  host.directoryExists = (directory) => {
    if ([...normalized.keys()].some((file) => file.startsWith(`${ts.sys.resolvePath(directory)}/`)))
      return true;
    return ts.sys.directoryExists?.(directory) ?? false;
  };
  let roots = [...program.getRootFileNames()];
  if (addedModule !== undefined && shouldInclude(program, addedModule))
    roots = [...roots, addedModule];
  const checked = ts.createProgram({
    rootNames: roots,
    options: program.getCompilerOptions(),
    host,
  });
  return errors(checked);
}

function shouldInclude(program: ts.Program, file: string): boolean {
  const config = program.getCompilerOptions().configFilePath;
  if (config === undefined) return false;
  const parsed = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: () => undefined,
    },
  );
  const raw = parsed?.raw as
    | { readonly include?: readonly string[]; readonly exclude?: readonly string[] }
    | undefined;
  if (raw?.include === undefined) return false;
  const path = ts.sys.resolvePath(file);
  const matches = (entry: string) => {
    if (/[{[(!]/u.test(entry)) return false;
    const absolute = ts.sys.resolvePath(`${config.slice(0, config.lastIndexOf('/'))}/${entry}`);
    try {
      return matchesGlob(path, absolute) || matchesGlob(path, `${absolute}/**/*`);
    } catch {
      return false;
    }
  };
  return raw.include.some(matches) && !(raw.exclude ?? []).some(matches);
}

function mapped(start: number, edits: readonly TextEdit[]): number {
  let position = start;
  for (const edit of [...edits].toSorted((a, b) => a.start - b.start)) {
    if (edit.start >= start) break;
    position += edit.text.length - (edit.end - edit.start);
  }
  return position;
}

export function sameErrors(
  before: readonly TypeError[],
  after: readonly TypeError[],
  edits: readonly TextEdit[] = [],
): boolean {
  if (before.length !== after.length) return false;
  return before.every((error, index) => {
    const next = after[index];
    return (
      next !== undefined &&
      error.code === next.code &&
      error.message === next.message &&
      mapped(error.start, edits) === next.start &&
      error.file === next.file
    );
  });
}
