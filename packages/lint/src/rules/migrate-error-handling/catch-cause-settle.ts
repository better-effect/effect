import type { SourceCode } from '@oxlint/plugins';
import { asNode, entityPath, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { soleArgument } from '../../kit/call-shapes.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { separateWords } from '../../kit/separate-words.ts';
import { indentBefore } from '../../kit/text.ts';
import type { Guard, ParsedCatch } from './catch-cause-handler.ts';
import { memberOf, ownNodes } from './catch-cause-nodes.ts';
import type { Bindings, Edit } from './catch-cause-nodes.ts';

export interface ContextNames {
  readonly use: string;
  readonly fail: string;
}

export interface InlineSite {
  readonly statement: NodeRecord;
  readonly names: ContextNames;
  readonly hasFail: boolean;
}

export interface CatchEnv {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
  readonly call: NodeRecord;
  readonly parsed: ParsedCatch;
  readonly guard: Guard | undefined;
  readonly outcome: string;
  readonly squash: readonly Edit[];
  readonly opName: string;
}

function applyEdits(source: string, start: number, end: number, edits: readonly Edit[]): string {
  const sorted = separateWords(source, edits).toSorted((leftEdit, rightEdit) => {
    const byStart = leftEdit.range[0] - rightEdit.range[0];
    return byStart !== 0 ? byStart : leftEdit.range[1] - rightEdit.range[1];
  });
  let out = '';
  let cursor = start;
  for (const edit of sorted) {
    out += source.slice(cursor, edit.range[0]) + edit.text;
    cursor = edit.range[1];
  }
  return out + source.slice(cursor, end);
}

function returnStatements(statements: readonly NodeRecord[], skip: number): readonly NodeRecord[] {
  const returns: NodeRecord[] = [];
  for (const statement of statements.slice(skip)) {
    if (statement['type'] === 'ReturnStatement') returns.push(statement);
    for (const node of ownNodes(statement)) {
      if (node['type'] === 'ReturnStatement') returns.push(node);
    }
  }
  return returns;
}

function mapFail(
  value: NodeRecord,
  wrapped: NodeRecord,
  names: ContextNames,
  edits: Edit[],
  errors: string[],
): void {
  const callee = value['callee'];
  if (isRecord(callee)) edits.push({ range: rangeOf(callee), text: names.fail });
  const klass = wrapped['type'] === 'NewExpression' ? entityPath(wrapped['callee']) : undefined;
  if (klass !== undefined && !errors.includes(klass)) errors.push(klass);
}

function mapReturned(
  value: NodeRecord,
  bindings: Bindings,
  names: ContextNames,
  edits: Edit[],
  errors: string[],
): void {
  const shape = memberOf(value, bindings);
  const wrapped = soleArgument(value);
  const [start, end] = rangeOf(value);
  if (shape === 'Effect.succeed' && wrapped !== undefined) {
    const [argStart, argEnd] = rangeOf(wrapped);
    edits.push({ range: [start, argStart], text: '' }, { range: [argEnd, end], text: '' });
  } else if (shape === 'Effect.fail' && wrapped !== undefined) {
    mapFail(value, wrapped, names, edits, errors);
  } else {
    edits.push(
      { range: [start, start], text: `await ${names.use}(` },
      { range: [end, end], text: ')' },
    );
  }
}

function mapAllReturned(
  body: NodeRecord,
  statements: readonly NodeRecord[],
  skip: number,
  bindings: Bindings,
  names: ContextNames,
  edits: Edit[],
  errors: string[],
): void {
  if (body['type'] !== 'BlockStatement') {
    mapReturned(body, bindings, names, edits, errors);
    return;
  }
  for (const statement of returnStatements(statements, skip)) {
    const value = statement['argument'];
    if (isRecord(value)) mapReturned(value, bindings, names, edits, errors);
  }
}

function preludeOf(
  operandText: string,
  outcome: string,
  hasGuard: boolean,
  settleName: string,
  useName: string,
): readonly string[] {
  return [
    `const ${outcome} = await ${useName}(${settleName}(${operandText}));`,
    `if (${outcome}.kind === 'ok') return ${outcome}.value;`,
    ...(hasGuard ? [`if (${outcome}.kind === 'aborted') throw ${outcome}.reason;`] : []),
  ];
}

function bodyLinesOf(
  sourceCode: SourceCode,
  body: NodeRecord,
  statements: readonly NodeRecord[],
  first: NodeRecord | undefined,
  edits: readonly Edit[],
): { readonly lines: readonly string[]; readonly sourceIndent: string } {
  const source = sourceCode.text;
  if (body['type'] !== 'BlockStatement') {
    const [from, to] = rangeOf(body);
    return { lines: [`return ${applyEdits(source, from, to, edits)};`], sourceIndent: '' };
  }
  const last = statements.at(-1);
  if (first === undefined || last === undefined) return { lines: [], sourceIndent: '' };
  const [from] = rangeOf(first);
  const [, to] = rangeOf(last);
  return {
    lines: applyEdits(source, from, to, edits).split('\n'),
    sourceIndent: indentBefore(sourceCode, first),
  };
}

function joinLines(
  prelude: readonly string[],
  bodyLines: readonly string[],
  sourceIndent: string,
  bodyIndent: string,
  inline: boolean,
): string {
  const reindented = bodyLines.map((line, index) => {
    if (index === 0) return line;
    return line.startsWith(sourceIndent) ? `${bodyIndent}${line.slice(sourceIndent.length)}` : line;
  });
  const lines = [...prelude, ...(reindented.length === 0 ? [] : [reindented[0] ?? ''])]
    .map((line) => `${bodyIndent}${line}`)
    .concat(reindented.slice(1));
  const joined = lines.join('\n');
  return inline ? joined.slice(bodyIndent.length) : joined;
}

export function settleStatements(
  env: CatchEnv,
  names: ContextNames,
  site: InlineSite | undefined,
): { readonly joined: string; readonly errors: readonly string[]; readonly usesFail: boolean } {
  const { sourceCode, call, parsed, guard, outcome } = env;
  const { operand, body } = parsed;
  const statements = body['type'] === 'BlockStatement' ? nodesOf(body['body']) : [];
  const skip = guard === undefined ? 0 : 1;
  const edits = [...env.squash];
  const errors: string[] = [];
  mapAllReturned(body, statements, skip, env.bindings, names, edits, errors);
  const usesFail = errors.length > 0 || edits.some((edit) => edit.text === names.fail);
  const prelude = preludeOf(
    sourceCode.getText(asNode(operand)),
    outcome,
    guard !== undefined,
    emittedName(sourceCode, 'settle'),
    names.use,
  );
  const { lines, sourceIndent } = bodyLinesOf(
    sourceCode,
    body,
    statements,
    statements[skip],
    edits,
  );
  const indent = indentBefore(sourceCode, site?.statement ?? call);
  const bodyIndent = site === undefined ? `${indent}  ` : indent;
  return {
    joined: joinLines(prelude, lines, sourceIndent, bodyIndent, site !== undefined),
    errors,
    usesFail,
  };
}
