import { causeOf, panic, run } from '@better-effect/core';
import ts from 'typescript';
import type { FileEdit, FixContext, FixGenerator } from './fix.ts';
import {
  EMPTY_ASSERTION_RULE,
  LEFT_CAST_EXPORTED,
  LEFT_CAST_NOT_ARGUMENT,
  LEFT_CAST_NOT_NEEDED,
  LEFT_CAST_NO_PROJECT,
  LEFT_CAST_OTHER_ERROR,
  LEFT_CAST_SAME_LINE,
  LEFT_CAST_SHAPE,
  applyEdits,
  testFilesOf,
} from './fix-sites.ts';
import type { TextEdit } from './fix-sites.ts';
import { errorsOf, programOf, sameErrors, sourceFileOf } from './fix-type-check.ts';

interface Candidate {
  readonly cast: ts.AsExpression | ts.TypeAssertion;
  readonly argument: ts.Expression;
  readonly callee: string;
  readonly line: number;
  readonly exported: boolean;
}

function neverCast(node: ts.Expression): node is ts.AsExpression | ts.TypeAssertion {
  if (ts.isAsExpression(node)) return node.type.kind === ts.SyntaxKind.NeverKeyword;
  return ts.isTypeAssertionExpression(node) && node.type.kind === ts.SyntaxKind.NeverKeyword;
}

function calleeText(node: ts.Expression, source: ts.SourceFile): string {
  if (ts.isIdentifier(node)) return node.text;
  if (
    ts.isPropertyAccessExpression(node) &&
    (ts.isIdentifier(node.expression) || ts.isPropertyAccessExpression(node.expression))
  )
    return node.getText(source);
  return 'the call';
}

function isExported(node: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current !== undefined && !ts.isSourceFile(current)) {
    if (
      ts.canHaveModifiers(current) &&
      ts
        .getModifiers(current)
        ?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true
    )
      return true;
    current = current.parent;
  }
  return false;
}

function candidatesOf(file: string, text: string): readonly Candidate[] {
  const source = sourceFileOf(file, text);
  const found: Candidate[] = [];
  const visit = (node: ts.Node) => {
    if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) {
      ts.forEachChild(node, visit);
      return;
    }
    const args = node.arguments;
    if (args !== undefined) {
      for (const cast of args) {
        if (!neverCast(cast)) continue;
        const expression = cast.expression;
        if (ts.isArrayLiteralExpression(expression) && expression.elements.length === 0) continue;
        const location = source.getLineAndCharacterOfPosition(cast.getStart(source));
        found.push({
          cast,
          argument: expression,
          callee: calleeText(node.expression, source),
          line: location.line + 1,
          exported: isExported(node),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function keyFor(program: ts.Program, cwd: string, file: string): string {
  return (
    program.getSourceFiles().find((entry) => entry.fileName.endsWith(file))?.fileName ??
    `${cwd}/${file}`
  );
}

function removedText(
  source: string,
  candidates: readonly Candidate[],
): { readonly text: string; readonly edits: readonly TextEdit[] } {
  const edits = candidates.map(({ cast }) => ({
    start: cast.getStart(),
    end: cast.end,
    text: cast.expression.getText(),
  }));
  return { text: applyEdits(source, edits), edits };
}

function candidateReason(
  candidate: Candidate,
  all: readonly Candidate[],
  errors: ReturnType<typeof errorsOf>,
  file: string,
): string | undefined {
  if (candidate.exported) return LEFT_CAST_EXPORTED;
  if (ts.isAsExpression(candidate.argument) || ts.isTypeAssertionExpression(candidate.argument))
    return LEFT_CAST_SHAPE;
  if (/\/\/|\/\*/u.exec(candidate.cast.getText()) !== null) return LEFT_CAST_SHAPE;
  if (all.filter((entry) => entry.line === candidate.line).length > 1) return LEFT_CAST_SAME_LINE;
  const relevant = errors.filter(
    (error) => error.file.endsWith(file) && error.start === candidate.argument.getStart(),
  );
  if (relevant.length === 0) return LEFT_CAST_NOT_NEEDED;
  if (
    !relevant.some((error) => error.code === 2345 && error.length === candidate.argument.getWidth())
  )
    return LEFT_CAST_NOT_ARGUMENT;
  return undefined;
}

function lineStart(text: string, position: number): number {
  return text.lastIndexOf('\n', position - 1) + 1;
}

function directive(candidate: Candidate, source: string): TextEdit {
  const start = lineStart(source, candidate.cast.getStart());
  const prefix = source.slice(start, candidate.cast.getStart());
  const indent = /^[\t ]*/u.exec(prefix)?.[0] ?? '';
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return {
    start,
    end: start,
    text: `${indent}// @ts-expect-error -- \`${candidate.callee}\` gets an argument of the wrong type, on purpose${newline}`,
  };
}

async function editFile(context: FixContext, file: string): Promise<FileEdit | undefined> {
  const text = await context.read(file);
  if (text === undefined) return undefined;
  const candidates = candidatesOf(file, text);
  if (candidates.length === 0) return undefined;
  const program = await programOf(context.cwd, file, text);
  if (program === undefined) {
    for (const candidate of candidates)
      context.site({
        file,
        line: candidate.line,
        rule: EMPTY_ASSERTION_RULE,
        outcome: 'left',
        suggestion: LEFT_CAST_NO_PROJECT,
      });
    return undefined;
  }
  const sourceKey = keyFor(program, context.cwd, file);
  const before = errorsOf(program, new Map([[sourceKey, text]]));
  const removed = removedText(text, candidates);
  const after = errorsOf(program, new Map([[sourceKey, removed.text]]));
  const accepted: Candidate[] = [];
  for (const candidate of candidates) {
    const reason = candidateReason(candidate, candidates, after, file);
    if (reason === undefined) accepted.push(candidate);
    else
      context.site({
        file,
        line: candidate.line,
        rule: EMPTY_ASSERTION_RULE,
        outcome: 'left',
        suggestion: reason,
      });
  }
  return finishFile(context, file, text, sourceKey, program, before, accepted);
}

function finishFile(
  context: FixContext,
  file: string,
  text: string,
  sourceKey: string,
  program: ts.Program,
  before: ReturnType<typeof errorsOf>,
  candidates: readonly Candidate[],
): FileEdit | undefined {
  if (candidates.length === 0) return undefined;
  const edits: TextEdit[] = candidates.map(({ cast }) => ({
    start: cast.getStart(),
    end: cast.end,
    text: cast.expression.getText(),
  }));
  const directives = candidates.map((candidate) => directive(candidate, text));
  const output = applyEdits(text, [...edits, ...directives]);
  const after = errorsOf(program, new Map([[sourceKey, output]]));
  if (!sameErrors(before, after, [...edits, ...directives])) {
    for (const candidate of candidates)
      context.site({
        file,
        line: candidate.line,
        rule: EMPTY_ASSERTION_RULE,
        outcome: 'left',
        suggestion: LEFT_CAST_OTHER_ERROR,
      });
    return undefined;
  }
  for (const candidate of candidates)
    context.site({ file, line: candidate.line, rule: EMPTY_ASSERTION_RULE, outcome: 'mechanical' });
  return { file, text: output };
}

async function filesOf(context: FixContext): Promise<readonly string[]> {
  const listed = await run(testFilesOf(context));
  if (listed.kind !== 'ok') return panic(causeOf(listed));
  return listed.value;
}

export const wrongArgumentFixes: FixGenerator = Object.freeze({
  id: 'wrong-argument',
  async generate(context: FixContext): Promise<readonly FileEdit[]> {
    const edits: FileEdit[] = [];
    for (const file of await filesOf(context)) {
      const edit = await editFile(context, file);
      if (edit !== undefined) edits.push(edit);
    }
    return edits;
  },
});
