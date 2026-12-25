import type { Rule } from 'eslint';
import ts from 'typescript';
import { matchesGlob } from 'node:path';
import { siteLinter } from './fix-sites.ts';
import type { TextEdit } from './fix-sites.ts';

interface ProgramServices {
  readonly program?: unknown;
}

function isProgram(value: unknown): value is ts.Program {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getSourceFiles' in value &&
    typeof value.getSourceFiles === 'function' &&
    'getCompilerOptions' in value &&
    typeof value.getCompilerOptions === 'function'
  );
}

function programServices(value: unknown): ProgramServices | undefined {
  if (typeof value !== 'object' || value === null || !('program' in value)) return undefined;
  const program: unknown = value.program;
  return isProgram(program) ? { program } : undefined;
}

export function sourceFileOf(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function absolutePath(file: string): string {
  return ts.sys.resolvePath(file);
}

function stringList(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const found: string[] = [];
  for (const item of value) {
    const entry: unknown = item;
    if (typeof entry !== 'string') return undefined;
    found.push(entry);
  }
  return found;
}

export async function programOf(
  cwd: string,
  file: string,
  text: string,
): Promise<ts.Program | undefined> {
  let program: ts.Program | undefined;
  const rule: Rule.RuleModule = {
    create(context) {
      const services = programServices(Reflect.get(context.sourceCode, 'parserServices'));
      if (services !== undefined && isProgram(services.program)) program = services.program;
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
  const normalized = new Map([...texts].map(([file, text]) => [absolutePath(file), text]));
  host.readFile = (file) => normalized.get(absolutePath(file)) ?? originalRead(file);
  host.fileExists = (file) => normalized.has(absolutePath(file)) || originalExists(file);
  host.getSourceFile = (file, languageVersion, onError, shouldCreateNewSourceFile) => {
    const text = normalized.get(absolutePath(file));
    return text === undefined
      ? originalGetSource(file, languageVersion, onError, shouldCreateNewSourceFile)
      : ts.createSourceFile(file, text, languageVersion);
  };
  host.directoryExists = (directory) => {
    if ([...normalized.keys()].some((file) => file.startsWith(`${absolutePath(directory)}/`)))
      return true;
    return ts.sys.directoryExists(directory);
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
  const configValue = program.getCompilerOptions()['configFilePath'];
  if (typeof configValue !== 'string') return false;
  const host: ts.ParseConfigFileHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    readDirectory: (...args) => ts.sys.readDirectory(...args),
    fileExists: (path) => ts.sys.fileExists(path),
    readFile: (path) => ts.sys.readFile(path),
    getCurrentDirectory: () => ts.sys.getCurrentDirectory(),
    onUnRecoverableConfigFileDiagnostic: () => undefined,
  };
  const parsed = ts.getParsedCommandLineOfConfigFile(configValue, {}, host);
  const raw: unknown = parsed?.raw;
  if (typeof raw !== 'object' || raw === null) return false;
  const includes = stringList(Reflect.get(raw, 'include'));
  const excluded = stringList(Reflect.get(raw, 'exclude')) ?? [];
  if (includes === undefined) return false;
  const config = configValue;
  const path = absolutePath(file);
  const matches = (entry: string) => {
    if (/[{[(!]/u.test(entry)) return false;
    const absolute = absolutePath(`${config.slice(0, config.lastIndexOf('/'))}/${entry}`);
    return matchesGlob(path, absolute) || matchesGlob(path, `${absolute}/**/*`);
  };
  return includes.some(matches) && !excluded.some(matches);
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
      next?.code === error.code &&
      next.message === error.message &&
      mapped(error.start, edits) === next.start &&
      error.file === next.file
    );
  });
}
