import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { emittedNameAt } from '../../kit/emitted-names.ts';
import { childOf, scopeAt } from '../../kit/node-guards.ts';

const CLOCK_NAME = 'clock';
const SPARE_CLOCK_NAME = 'testClock';

export const FUNCTIONS: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
]);

export interface Rewrite {
  readonly range: readonly [number, number];
  readonly text: string;
}

export interface TestCall {
  readonly call: NodeRecord;
  readonly form: string;
  readonly live: boolean;
  readonly each: boolean;
  readonly suffix: string;
  readonly kept: readonly (readonly [number, number])[];
}

interface Returned {
  readonly program: NodeRecord;
  readonly before: string;
  readonly after: string;
}

interface Names {
  readonly run: string;
  readonly assertOk: string;
  readonly fakeClock: string | undefined;
}

export function sliceOf(sourceCode: SourceCode, from: number, to: number): string {
  return sourceCode.text.slice(from, to);
}

export function textOf(sourceCode: SourceCode, node: NodeRecord): string {
  return sliceOf(sourceCode, ...rangeOf(node));
}

function returnsIn(node: NodeRecord): number {
  let count = 0;
  for (const child of childNodes(node)) {
    if (FUNCTIONS.has(String(child['type']))) continue;
    count += (child['type'] === 'ReturnStatement' ? 1 : 0) + returnsIn(child);
  }
  return count;
}

function isPlainFunction(node: NodeRecord | undefined): node is NodeRecord {
  if (node === undefined) return false;
  const isExpression =
    node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression';
  return (
    isExpression &&
    node['async'] !== true &&
    node['generator'] !== true &&
    !isRecord(node['id']) &&
    !isRecord(node['returnType']) &&
    !isRecord(node['typeParameters'])
  );
}

function returnedBy(sourceCode: SourceCode, fn: NodeRecord): Returned | undefined {
  const body = childOf(fn, 'body');
  if (body === undefined) return undefined;
  if (body['type'] !== 'BlockStatement') return { program: body, before: '', after: '' };
  const last = nodesOf(body['body']).at(-1);
  const program = last?.['type'] === 'ReturnStatement' ? childOf(last, 'argument') : undefined;
  if (last === undefined || program === undefined || returnsIn(body) !== 1) return undefined;
  const [start, end] = rangeOf(body);
  const [from, to] = rangeOf(last);
  return {
    program,
    before: sliceOf(sourceCode, start + 1, from).trim(),
    after: sliceOf(sourceCode, to, end - 1).trim(),
  };
}

function takenNames(sourceCode: SourceCode, fn: NodeRecord): ReadonlySet<string> {
  const inner = scopeAt(sourceCode, fn);
  const taken = new Set<string>((inner?.through ?? []).map((use) => use.identifier.name));
  for (let scope = inner; scope !== null; scope = scope.upper) {
    for (const variable of scope.variables) {
      if (variable.defs.length > 0) taken.add(variable.name);
    }
  }
  return taken;
}

function clockNameFor(sourceCode: SourceCode, fn: NodeRecord): string {
  const taken = takenNames(sourceCode, fn);
  if (!taken.has(CLOCK_NAME)) return CLOCK_NAME;
  let name = SPARE_CLOCK_NAME;
  for (let counter = 2; taken.has(name); counter += 1) {
    name = `${SPARE_CLOCK_NAME}${String(counter)}`;
  }
  return name;
}

function namesAt(sourceCode: SourceCode, test: TestCall, fn: NodeRecord): Names | undefined {
  const named = (name: string): string | undefined =>
    emittedNameAt(sourceCode, name, asNode(test.call), asNode(fn));
  const run = named('run');
  const assertOk = named('assertOk');
  const fakeClock = test.live ? undefined : named('fakeClock');
  if (run === undefined || assertOk === undefined) return undefined;
  return test.live || fakeClock !== undefined ? { run, assertOk, fakeClock } : undefined;
}

function programText(sourceCode: SourceCode, program: NodeRecord): string {
  const text = textOf(sourceCode, program);
  return program['type'] === 'SequenceExpression' ? `(${text})` : text;
}

function bodyText(
  sourceCode: SourceCode,
  fn: NodeRecord,
  returned: Returned,
  names: Names,
): string {
  const params = nodesOf(fn['params']);
  const first = params[0];
  const last = params.at(-1);
  const parameters =
    first === undefined || last === undefined
      ? ''
      : sliceOf(sourceCode, rangeOf(first)[0], rangeOf(last)[1]);
  const clock = names.fakeClock === undefined ? undefined : clockNameFor(sourceCode, fn);
  const option = clock === CLOCK_NAME ? CLOCK_NAME : `${CLOCK_NAME}: ${String(clock)}`;
  const options = clock === undefined ? '' : `, { ${option} }`;
  const program = programText(sourceCode, returned.program);
  return [
    `async (${parameters}) => {`,
    clock === undefined ? '' : `const ${clock} = ${String(names.fakeClock)}();`,
    returned.before,
    `${names.assertOk}(await ${names.run}(${program}, {}${options}));`,
    returned.after,
    '}',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

function isNumber(node: NodeRecord): boolean {
  return node['type'] === 'Literal' && typeof node['value'] === 'number';
}

function movedOptions(
  sourceCode: SourceCode,
  body: NodeRecord,
  limit: NodeRecord | undefined,
): NodeRecord | 'stays' | 'manual' {
  if (limit === undefined || isNumber(limit)) return 'stays';
  if (limit['type'] !== 'ObjectExpression') return 'manual';
  return sourceCode.getTokenAfter(asNode(body))?.value === ',' ? limit : 'manual';
}

function dropsComment(sourceCode: SourceCode, callee: NodeRecord, test: TestCall): boolean {
  return sourceCode.getCommentsInside(asNode(callee)).some((comment) => {
    const [start, end] = rangeOf({ range: comment.range });
    return !test.kept.some(([from, to]) => from <= start && end <= to);
  });
}

function hasPlainShape(
  sourceCode: SourceCode,
  test: TestCall,
  args: readonly NodeRecord[],
): boolean {
  const { call } = test;
  const callee = childOf(call, 'callee');
  return (
    callee !== undefined &&
    !isRecord(call['typeArguments']) &&
    !isRecord(call['typeParameters']) &&
    (args.length === 2 || args.length === 3) &&
    args.every((argument) => argument['type'] !== 'SpreadElement') &&
    !dropsComment(sourceCode, callee, test)
  );
}

export function rewriteOf(
  sourceCode: SourceCode,
  test: TestCall,
  object: string,
): Rewrite | undefined {
  const args = nodesOf(test.call['arguments']);
  const [, fn, limit] = args;
  const callee = childOf(test.call, 'callee');
  if (!hasPlainShape(sourceCode, test, args) || callee === undefined || !isPlainFunction(fn)) {
    return undefined;
  }
  const returned = returnedBy(sourceCode, fn);
  const options = movedOptions(sourceCode, fn, limit);
  const names = namesAt(sourceCode, test, fn);
  if (returned === undefined || options === 'manual' || names === undefined) return undefined;
  if (test.each && nodesOf(fn['params']).length > 1) return undefined;
  const [start, calleeEnd] = rangeOf(callee);
  const [bodyStart, bodyEnd] = rangeOf(fn);
  const body = bodyText(sourceCode, fn, returned, names);
  const head = `${object}${test.suffix}${sliceOf(sourceCode, calleeEnd, bodyStart)}`;
  return options === 'stays'
    ? { range: [start, bodyEnd], text: `${head}${body}` }
    : {
        range: [start, rangeOf(options)[1]],
        text: `${head}${textOf(sourceCode, options)}, ${body}`,
      };
}
