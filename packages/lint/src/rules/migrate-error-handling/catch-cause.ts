import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function entityPath(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const name = nameOf(node);
  if (name !== undefined) return name;
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const object = entityPath(node['object']);
  const property = nameOf(node['property']);
  return object === undefined || property === undefined ? undefined : `${object}.${property}`;
}

function queryOf(node: NodeRecord): string | undefined {
  if (node['type'] === 'CallExpression') {
    const path = entityPath(node['callee']);
    return path === undefined ? undefined : `ReturnType<typeof ${path}>`;
  }
  const path = entityPath(node);
  return path === undefined ? undefined : `typeof ${path}`;
}

/** The call `module.member(...args)` when `node` resolves to that Effect member. */
function effectCall(
  node: unknown,
  bindings: Bindings,
  module: string,
  member: string,
): readonly NodeRecord[] | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
  const callee = node['callee'];
  if (
    !isRecord(callee) ||
    (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier')
  ) {
    return undefined;
  }
  const used = resolveEffectMember(asNode(callee), bindings);
  return used?.module === module && used.member === member
    ? (node['arguments'] as readonly NodeRecord[])
    : undefined;
}

function isParam(node: unknown, param: string): boolean {
  return nameOf(node) === param;
}

/**
 * Settle-body text of `Effect.catchCause(source, (cause) => { ... })` when the handler has exactly the shape
 * interrupt passthrough, squash, compensation call piped into `andThen(fail(new X(...)))`; otherwise undefined.
 */
export function settleBodyText(
  args: readonly NodeRecord[],
  sourceCode: SourceCode,
  bindings: Bindings,
): string | undefined {
  const [write, handler] = args;
  if (args.length !== 2 || write === undefined || handler === undefined) return undefined;
  const writeQuery = queryOf(write);
  const params = handler['params'] as readonly NodeRecord[] | undefined;
  const body = handler['body'];
  if (
    writeQuery === undefined ||
    handler['type'] !== 'ArrowFunctionExpression' ||
    params?.length !== 1 ||
    !isRecord(body) ||
    body['type'] !== 'BlockStatement'
  ) {
    return undefined;
  }
  const param = nameOf(params[0]);
  const statements = body['body'] as readonly NodeRecord[];
  const [guard, squash, tail] = statements;
  if (
    param === undefined ||
    statements.length !== 3 ||
    guard === undefined ||
    squash === undefined ||
    tail === undefined
  ) {
    return undefined;
  }
  const interrupt = effectCall(guard['test'], bindings, 'Cause', 'hasInterruptsOnly');
  const passed = guard['consequent'];
  const passedReturn =
    isRecord(passed) && passed['type'] === 'BlockStatement'
      ? (passed['body'] as readonly NodeRecord[])[0]
      : passed;
  const rethrown = isRecord(passedReturn)
    ? effectCall(passedReturn['argument'], bindings, 'Effect', 'failCause')
    : undefined;
  if (
    guard['type'] !== 'IfStatement' ||
    !isParam(interrupt?.[0], param) ||
    !isParam(rethrown?.[0], param)
  ) {
    return undefined;
  }
  const declarators =
    squash['type'] === 'VariableDeclaration'
      ? (squash['declarations'] as readonly NodeRecord[])
      : [];
  const declarator = declarators[0];
  const squashed =
    declarator === undefined
      ? undefined
      : effectCall(declarator['init'], bindings, 'Cause', 'squash');
  const errorName = declarator === undefined ? undefined : nameOf(declarator['id']);
  if (declarators.length !== 1 || errorName === undefined || !isParam(squashed?.[0], param)) {
    return undefined;
  }
  const chain = tail['type'] === 'ReturnStatement' ? tail['argument'] : undefined;
  if (!isRecord(chain) || chain['type'] !== 'CallExpression') return undefined;
  const pipe = chain['callee'];
  const piped = chain['arguments'] as readonly NodeRecord[];
  if (
    !isRecord(pipe) ||
    pipe['type'] !== 'MemberExpression' ||
    nameOf(pipe['property']) !== 'pipe'
  ) {
    return undefined;
  }
  const compensation = pipe['object'];
  const andThen =
    piped.length === 1 ? effectCall(piped[0], bindings, 'Effect', 'andThen') : undefined;
  const failure = effectCall(andThen?.[0], bindings, 'Effect', 'fail')?.[0];
  const compensationQuery = isRecord(compensation) ? queryOf(compensation) : undefined;
  const klass =
    failure !== undefined && failure['type'] === 'NewExpression'
      ? entityPath(failure['callee'])
      : undefined;
  if (
    !isRecord(compensation) ||
    compensationQuery === undefined ||
    failure === undefined ||
    klass === undefined
  ) {
    return undefined;
  }
  const text = (node: NodeRecord): string => sourceCode.getText(asNode(node));
  return [
    `op<{ errors: ${klass} | ErrorOf<${compensationQuery}>; deps: Deps<${writeQuery}> & Deps<${compensationQuery}> }>()(async ({ use, fail }) => {`,
    `  const o = await use(settle(${text(write)}));`,
    "  if (o.kind === 'ok') return o.value;",
    "  if (o.kind === 'aborted') throw o.reason;",
    `  const ${errorName} = o.kind === 'failure' ? o.error : o.defect;`,
    `  await use(${text(compensation)});`,
    `  return fail(${text(failure)});`,
    '})',
  ].join('\n');
}
