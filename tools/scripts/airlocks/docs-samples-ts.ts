import { Parser } from 'commonmark';
import ts from 'typescript';

export interface FencedBlock {
  readonly info: string;
  readonly text: string;
  readonly openingLine: number;
}

export interface SwitchShape {
  readonly line: number;
  readonly labels: readonly string[];
}

export interface CallShape {
  readonly line: number;
  readonly callee: string;
  readonly firstText: string;
}

export interface SampleShapes {
  readonly switches: readonly SwitchShape[];
  readonly calls: readonly CallShape[];
}

export function fencedBlocks(page: string): readonly FencedBlock[] {
  const walker = new Parser().parse(page).walker();
  const blocks: FencedBlock[] = [];
  for (let step = walker.next(); step !== null; step = walker.next()) {
    const { type, info, literal, sourcepos } = step.node;
    if (type !== 'code_block' || info === null || info === '') continue;
    blocks.push({ info, text: literal ?? '', openingLine: sourcepos[0][0] });
  }
  return blocks;
}

function caseLabels({ caseBlock }: ts.SwitchStatement): readonly string[] {
  return caseBlock.clauses.flatMap((clause) =>
    ts.isCaseClause(clause) && ts.isStringLiteralLike(clause.expression)
      ? [clause.expression.text]
      : [],
  );
}

function literalCall(call: ts.CallExpression, line: number): readonly CallShape[] {
  const [first] = call.arguments;
  if (!ts.isIdentifier(call.expression) || first === undefined) return [];
  if (!ts.isStringLiteralLike(first)) return [];
  return [{ line, callee: call.expression.text, firstText: first.text }];
}

export function sampleShapes(fileName: string, code: string): SampleShapes {
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true);
  const switches: SwitchShape[] = [];
  const calls: CallShape[] = [];
  const lineOf = (node: ts.Node): number =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const visit = (node: ts.Node): void => {
    if (ts.isSwitchStatement(node)) {
      switches.push({ line: lineOf(node), labels: caseLabels(node) });
    }
    if (ts.isCallExpression(node)) calls.push(...literalCall(node, lineOf(node)));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { switches, calls };
}
