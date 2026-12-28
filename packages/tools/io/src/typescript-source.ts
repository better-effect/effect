import { isRecord } from '@better-effect/kernel/guards';
import path from 'node:path';
import ts from 'typescript';

export type NamedDeclaration =
  | ts.FunctionDeclaration
  | ts.ClassDeclaration
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.EnumDeclaration
  | ts.ModuleDeclaration;

const NAMED_DECLARATION_KINDS: readonly ts.SyntaxKind[] = Object.freeze([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.ClassDeclaration,
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.EnumDeclaration,
  ts.SyntaxKind.ModuleDeclaration,
]);

export function isNamedDeclaration(node: ts.Node): node is NamedDeclaration {
  return NAMED_DECLARATION_KINDS.includes(node.kind);
}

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
