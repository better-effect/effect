import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { descendantsOf, identifierName, spanningReplacement } from './edits.ts';
import type { Edit } from './edits.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Prefix of the generated factory function (`makeDelivery`). */
export const FACTORY_PREFIX = 'make';

/** Indent of generated factory bodies. */
const BODY_INDENT = '  ';

interface Dependency {
  readonly local: string;
  readonly klass: string;
  readonly key: string;
}

function layerMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    return undefined;
  }
  const callee = node['callee'];
  if (callee['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'Layer' ? use.member : undefined;
}

/** True for a static class property whose initializer is a `Layer.*` call. */
export function isStaticLayerMember(member: NodeRecord, bindings: Bindings): boolean {
  return (
    member['type'] === 'PropertyDefinition' &&
    member['static'] === true &&
    layerMember(member['value'], bindings) !== undefined
  );
}

function renameEdits(statement: NodeRecord, dependencies: readonly Dependency[]): readonly Edit[] {
  const keys = new Map(dependencies.map((dependency) => [dependency.local, dependency.key]));
  const edits: Edit[] = [];
  const skip = new Set<NodeRecord>();
  for (const node of [statement, ...descendantsOf(statement)]) {
    if (skip.has(node)) continue;
    const name = identifierName(node);
    const parent = parentOf(node);
    if (node['type'] === 'Property' && node['shorthand'] === true) {
      const value = identifierName(node['value']);
      const key = value === undefined ? undefined : keys.get(value);
      if (value !== undefined && key !== undefined) {
        edits.push({ range: rangeOf(node), text: `${value}: ${key}` });
        for (const child of [node['key'], node['value']]) if (isRecord(child)) skip.add(child);
      }
      continue;
    }
    const key = name === undefined ? undefined : keys.get(name);
    if (name === undefined || key === undefined || key === name || parent === undefined) continue;
    if (
      (parent['type'] === 'MemberExpression' &&
        parent['property'] === node &&
        parent['computed'] !== true) ||
      (parent['type'] === 'Property' && parent['key'] === node && parent['computed'] !== true)
    ) {
      continue;
    }
    edits.push({ range: rangeOf(node), text: key });
  }
  return edits;
}

function statementText(
  sourceCode: SourceCode,
  statement: NodeRecord,
  dependencies: readonly Dependency[],
  baseIndent: string,
): string | undefined {
  const [start, end] = rangeOf(statement);
  const replaced = spanningReplacement(sourceCode.text, [
    { range: [start, start], text: '' },
    { range: [end, end], text: '' },
    ...renameEdits(statement, dependencies),
  ]);
  const text = replaced?.text;
  if (text === undefined) return undefined;
  return text
    .split('\n')
    .map((line, index) =>
      index === 0
        ? `${BODY_INDENT}${line}`
        : `${BODY_INDENT}${line.startsWith(baseIndent) ? line.slice(baseIndent.length) : line}`,
    )
    .join('\n');
}

/** Dependency read by `const v = yield* Service;`, or undefined when the statement has another shape. */
function dependencyOf(statement: NodeRecord): Dependency | undefined {
  if (statement['type'] !== 'VariableDeclaration') return undefined;
  const declarations = statement['declarations'] as readonly NodeRecord[];
  const only = declarations.length === 1 ? declarations[0] : undefined;
  const local = identifierName(only?.['id']);
  const init = only?.['init'];
  if (
    local === undefined ||
    !isRecord(init) ||
    init['type'] !== 'YieldExpression' ||
    init['delegate'] !== true
  ) {
    return undefined;
  }
  const klass = identifierName(init['argument']);
  return klass === undefined ? undefined : { local, klass, key: depKey(klass) };
}

function reindentBase(sourceCode: SourceCode, node: NodeRecord): string {
  const [start] = rangeOf(node);
  const text = sourceCode.text;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, start))?.[0] ?? '';
}

/**
 * Text of the exported factory for a static `Layer.effect(this, Effect.gen(...))` / `Layer.succeed(this, impl)`
 * member, or undefined when the member has another shape.
 */
export function factoryText(
  sourceCode: SourceCode,
  className: string,
  member: NodeRecord,
  bindings: Bindings,
): string | undefined {
  const call = member['value'];
  const kind = layerMember(call, bindings);
  if (!isRecord(call)) return undefined;
  const args = call['arguments'] as readonly NodeRecord[];
  const [target, source] = args;
  if (args.length !== 2 || target?.['type'] !== 'ThisExpression' || source === undefined) {
    return undefined;
  }
  let dependencies: Dependency[] = [];
  let body: string[] = [];
  if (kind === 'succeed') {
    body = [`${BODY_INDENT}return ${sourceCode.getText(asNode(source))};`];
  } else if (kind === 'effect') {
    const generator =
      source['type'] === 'CallExpression'
        ? (source['arguments'] as readonly NodeRecord[])[0]
        : undefined;
    const callee = source['callee'];
    const use =
      isRecord(callee) && callee['type'] === 'MemberExpression'
        ? resolveEffectMember(asNode(callee), bindings)
        : undefined;
    const fnBody = generator?.['body'];
    if (
      use?.module !== 'Effect' ||
      use.member !== 'gen' ||
      generator?.['type'] !== 'FunctionExpression' ||
      !isRecord(fnBody)
    ) {
      return undefined;
    }
    const statements = fnBody['body'] as readonly NodeRecord[];
    const rest: NodeRecord[] = [];
    for (const statement of statements) {
      const dependency = dependencyOf(statement);
      if (dependency === undefined) rest.push(statement);
      else dependencies = [...dependencies, dependency];
    }
    if (
      rest.some((statement) =>
        descendantsOf(statement).some((n) => n['type'] === 'YieldExpression'),
      )
    ) {
      return undefined;
    }
    const first = statements[0];
    const baseIndent = first === undefined ? '' : reindentBase(sourceCode, first);
    for (const statement of rest) {
      const text = statementText(sourceCode, statement, dependencies, baseIndent);
      if (text === undefined) return undefined;
      body.push(text);
    }
  } else return undefined;
  const keys = dependencies.map((dependency) => dependency.key);
  const params =
    dependencies.length === 0
      ? '()'
      : `({ ${keys.join(', ')} }: { ${dependencies
          .map((dependency) => `${dependency.key}: ${dependency.klass}`)
          .join('; ')} })`;
  return [
    `export const ${FACTORY_PREFIX}${className} = async ${params}: Promise<${className}> => {`,
    ...body,
    '};',
  ].join('\n');
}
