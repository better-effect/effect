import ts from 'typescript';

export function parseSource(source: string): ts.SourceFile {
  return ts.createSourceFile('a.ts', source, ts.ScriptTarget.Latest, true);
}
