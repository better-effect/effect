import ts from 'typescript';
import type { SourceFile } from 'typescript';

export function sourceFileOf(
  file: string,
  text: string,
  target: ts.ScriptTarget = ts.ScriptTarget.Latest,
  setParentNodes = false,
): SourceFile {
  return ts.createSourceFile(file, text, target, setParentNodes);
}

export function isExportDeclaration(node: ts.Node): node is ts.ExportDeclaration {
  return ts.isExportDeclaration(node);
}
