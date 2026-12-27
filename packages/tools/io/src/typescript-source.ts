import { notImplemented } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import path from 'node:path';
import ts from 'typescript';

export function parseSource(file: string, text: string, kind?: ts.ScriptKind): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

export function baseCompilerOptions(root: string): ts.CompilerOptions | undefined {
  const read = ts.readConfigFile(path.join(root, 'tsconfig.base.json'), (file) =>
    ts.sys.readFile(file),
  );
  const config: unknown = read.config;
  const raw = read.error === undefined && isRecord(config) ? config['compilerOptions'] : undefined;
  const converted = isRecord(raw) ? ts.convertCompilerOptionsFromJson(raw, root) : undefined;
  return converted === undefined || converted.errors.length > 0 ? undefined : converted.options;
}

export function programOf(
  files: readonly string[],
  options: ts.CompilerOptions,
  host?: ts.CompilerHost,
): ts.Program {
  return ts.createProgram([...files], options, host);
}

export interface BuiltinImport {
  readonly specifier: string;
  readonly file: string;
  readonly line: number;
}

export const builtinImports: (program: ts.Program, entryFile: string) => readonly BuiltinImport[] =
  notImplemented;
