import ts from 'typescript';
import type { FileEdit, FixGenerator, FixSite } from './fix.ts';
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
import { errorsOf, programOf, sameErrors } from './fix-type-check.ts';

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
  ) {
    return node.getText(source);
  }
  return 'the call';
}

function candidateOf(node: ts.Node, source: ts.SourceFile): Candidate[] {
  if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return [];
  return (node.arguments ?? []).flatMap((argument) => {
    if (!neverCast(argument)) return [];
    if (
      ts.isArrayLiteralExpression(argument.expression) &&
      argument.expression.elements.length === 0
    )
      return [];
    let parent = node.parent;
    let exported = false;
    while (parent !== undefined && !ts.isSourceFile(parent)) {
      if (
        (ts.isFunctionDeclaration(parent) || ts.isVariableStatement(parent)) &&
        parent.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
      )
        exported = true;
      parent = parent.parent;
    }
    const position = source.getLineAndCharacterOfPosition(argument.getStart(source));
    return [
      {
        cast: argument,
        argument: argument.expression,
        callee: calleeText(node.expression, source),
        line: position.line + 1,
        exported,
      },
    ];
  });
}

function candidatesOf(text: string, file: string): Candidate[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: Candidate[] = [];
  const visit = (node: ts.Node) => {
    found.push(...candidateOf(node, source));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export const wrongArgumentFixes: FixGenerator = {
  id: 'wrong-argument',
  async generate(context): Promise<readonly FileEdit[]> {
    const files = await testFilesOf(context);
    const edits: FileEdit[] = [];
    for (const file of files) {
      const source = await context.read(file);
      if (source === undefined) continue;
      const candidates = candidatesOf(source, file);
      if (candidates.length === 0) continue;
      const program = await programOf(context.cwd, file, source);
      const before =
        program === undefined
          ? []
          : errorsOf(
              program,
              new Map([
                [
                  program.getSourceFiles().find((entry) => entry.fileName.endsWith(file))
                    ?.fileName ?? file,
                  source,
                ],
              ]),
            );
      const removalEdits: TextEdit[] = candidates.map(({ cast }) => ({
        start: cast.getStart(),
        end: cast.end,
        text: cast.expression.getText(),
      }));
      const without = applyEdits(source, removalEdits);
      const changedText = new Map([
        [
          program?.getSourceFiles().find((entry) => entry.fileName.endsWith(file))?.fileName ??
            file,
          without,
        ],
      ]);
      const after = program === undefined ? [] : errorsOf(program, changedText);
      const accepted: Candidate[] = [];
      for (let index = 0; index < candidates.length; index++) {
        const site = candidates[index];
        if (site === undefined) continue;
        let suggestion = LEFT_CAST_NOT_ARGUMENT;
        if (program === undefined) suggestion = LEFT_CAST_NO_PROJECT;
        else if (site.exported) suggestion = LEFT_CAST_EXPORTED;
        else if (ts.isAsExpression(site.argument) || ts.isTypeAssertionExpression(site.argument))
          suggestion = LEFT_CAST_SHAPE;
        else {
          const own = after.filter(
            (error) =>
              error.file.endsWith(file) &&
              error.code === 2345 &&
              error.start === site.argument.getStart(),
          );
          if (own.length === 0) suggestion = LEFT_CAST_NOT_NEEDED;
          else if (candidates.filter((other) => other.line === site.line).length > 1)
            suggestion = LEFT_CAST_SAME_LINE;
          else if (/\/\/|\/\*/u.test(source.slice(site.argument.getEnd(), site.cast.end)))
            suggestion = LEFT_CAST_SHAPE;
          else if (
            after.some(
              (error) =>
                error.file.endsWith(file) &&
                error.start === site.argument.getStart() &&
                (error.code !== 2345 || error.length !== site.argument.getWidth()),
            )
          )
            suggestion = LEFT_CAST_NOT_ARGUMENT;
          else accepted.push(site);
        }
        context.site({
          file,
          line: site.line,
          rule: EMPTY_ASSERTION_RULE,
          outcome: 'left',
          suggestion,
        });
      }
      if (accepted.length === 0 || program === undefined) continue;
      const acceptedEdits = accepted.map(({ cast }) => ({
        start: cast.getStart(),
        end: cast.end,
        text: cast.expression.getText(),
      }));
      const directives = accepted.map((site) => {
        const start = source.lastIndexOf('\n', site.cast.getStart() - 1) + 1;
        const indent = source.slice(start, site.cast.getStart()).match(/^[\t ]*/u)?.[0] ?? '';
        const newline = source.includes('\r\n') ? '\r\n' : '\n';
        return {
          start,
          end: start,
          text: `${indent}// @ts-expect-error -- \`${site.callee}\` gets an argument of the wrong type, on purpose${newline}`,
        };
      });
      const finalText = applyEdits(source, [...acceptedEdits, ...directives]);
      const finalErrors = errorsOf(
        program,
        new Map([
          [
            program.getSourceFiles().find((entry) => entry.fileName.endsWith(file))?.fileName ??
              file,
            finalText,
          ],
        ]),
      );
      if (!sameErrors(before, finalErrors, [...acceptedEdits, ...directives])) continue;
      for (const site of accepted)
        context.site({ file, line: site.line, rule: EMPTY_ASSERTION_RULE, outcome: 'mechanical' });
      edits.push({ file, text: finalText });
    }
    return edits;
  },
};
