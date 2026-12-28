import type { Context, Fixer } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { importedNames, resolvesToImport, scopeOf } from '../../kit/imports.ts';
import { declaredVariablesAt } from '../../kit/node-guards.ts';
import { hasPendingInnerUse } from '../../kit/ownership.ts';
import { importRemoval } from '../no-platform-duplicate/edits.ts';
import type { RunEnv } from './run-env.ts';
import { argumentsOf } from './run-env.ts';

const PLATFORM_SOURCES: ReadonlySet<string> = new Set([
  '@effect/platform-node',
  '@effect/platform-node-shared',
  '@effect/platform-node/NodeRuntime',
  '@effect/platform-node-shared/NodeRuntime',
]);

function programOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

function isPlatform(source: string): boolean {
  return PLATFORM_SOURCES.has(source);
}

function importedBinding(context: Context, identifier: NodeRecord): string | undefined {
  if (identifier['type'] !== 'Identifier') return undefined;
  const local = identifierName(identifier);
  if (local === undefined || !resolvesToImport(scopeOf(context, identifier), local))
    return undefined;
  const program = programOf(identifier);
  if (program === undefined) return undefined;
  const imported = importedNames(asNode(program)).get(local);
  return imported !== undefined && isPlatform(imported.source) ? local : undefined;
}

export function runMainLocal(context: Context, callee: NodeRecord): string | undefined {
  if (callee['type'] === 'Identifier') {
    const local = importedBinding(context, callee);
    if (local === undefined) return undefined;
    const program = programOf(callee);
    const imported = program === undefined ? undefined : importedNames(asNode(program)).get(local);
    return imported?.imported === 'runMain' && imported.source.endsWith('/NodeRuntime')
      ? local
      : undefined;
  }
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  if (identifierName(callee['property']) !== 'runMain' || !isRecord(callee['object'])) {
    return undefined;
  }
  const root = callee['object'];
  if (root['type'] !== 'Identifier') return undefined;
  const local = importedBinding(context, root);
  if (local === undefined) return undefined;
  const program = programOf(root);
  const imported = program === undefined ? undefined : importedNames(asNode(program)).get(local);
  return imported?.imported === 'NodeRuntime' || imported?.imported === '*' ? local : undefined;
}

function pipeCallback(context: Context, call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  const args = argumentsOf(call);
  const last = args.at(-1);
  if (last === undefined || runMainLocal(context, last) === undefined) return undefined;
  if (isRecord(callee) && callee['type'] === 'MemberExpression' && callee['computed'] !== true) {
    return identifierName(callee['property']) === 'pipe' && isRecord(callee['object'])
      ? callee['object']
      : undefined;
  }
  if (!isRecord(callee) || callee['type'] !== 'Identifier' || identifierName(callee) !== 'pipe') {
    return undefined;
  }
  const program = programOf(callee);
  if (program === undefined) return undefined;
  const imported = importedNames(asNode(program)).get('pipe');
  return imported?.source === 'effect' &&
    imported.imported === 'pipe' &&
    resolvesToImport(scopeOf(context, callee), 'pipe')
    ? args[0]
    : undefined;
}

function mainRoot(callee: NodeRecord): NodeRecord | undefined {
  if (callee['type'] === 'Identifier') return callee;
  return callee['type'] === 'MemberExpression' && isRecord(callee['object'])
    ? callee['object']
    : undefined;
}

function removableImport(
  context: Context,
  callee: NodeRecord,
): readonly (readonly [number, number])[] {
  const root = mainRoot(callee);
  if (root === undefined || programOf(root) === undefined || identifierName(root) === undefined) {
    return [];
  }
  const variable = declaredVariablesAt(context.sourceCode, root)[0];
  if (variable === undefined || variable.references.length !== 1) return [];
  const specifier = variable.defs[0]?.node;
  if (specifier === undefined || !isRecord(specifier)) return [];
  const declaration = parentOf(specifier);
  if (declaration?.['type'] !== 'ImportDeclaration') return [];
  const source = context.sourceCode.text;
  return [importRemoval(declaration, specifier, source)];
}

function optionsReport(node: NodeRecord | undefined): boolean | undefined {
  if (node === undefined) return false;
  if (node['type'] !== 'ObjectExpression' || !Array.isArray(node['properties'])) {
    return undefined;
  }
  const properties = nodesOf(node['properties']);
  if (properties.length === 0) return false;
  if (properties.length !== 1) return undefined;
  const property = properties[0];
  if (
    property?.['type'] !== 'Property' ||
    property['computed'] === true ||
    property['kind'] !== 'init'
  ) {
    return undefined;
  }
  if (identifierName(property['key']) !== 'disableErrorReporting') return undefined;
  const value = property['value'];
  if (!isRecord(value) || value['type'] !== 'Literal' || typeof value['value'] !== 'boolean') {
    return undefined;
  }
  return value['value'];
}

function runText(
  env: RunEnv,
  program: NodeRecord,
  options: NodeRecord | undefined,
): string | undefined {
  const report = optionsReport(options);
  if (report === undefined) return undefined;
  const provided = env.providedParts(program);
  const op = provided?.op ?? program;
  const deps = provided === undefined ? undefined : env.textOf(provided.deps);
  const optionParts = [
    ...(deps === undefined ? [] : [`deps: ${deps}`]),
    ...(report ? ['report: false'] : []),
  ];
  const suffix = optionParts.length === 0 ? '' : `, { ${optionParts.join(', ')} }`;
  return `${env.emitted('runMain')}(${env.textOf(op)}${suffix})`;
}

export function runMainCheck(env: RunEnv): (record: NodeRecord) => boolean {
  const { context, state } = env;
  const report = (
    record: NodeRecord,
    callee: NodeRecord,
    operand: NodeRecord,
    replacement: string | undefined,
  ): boolean => {
    if (replacement === undefined) {
      context.report({ node: asNode(record), messageId: 'fallbackRunMain' });
      return true;
    }
    if (hasPendingInnerUse(asNode(operand), state.bindings, true)) {
      context.report({ node: asNode(record), messageId: 'pendingInner' });
      return true;
    }
    const root = mainRoot(callee);
    const remove = root === undefined ? [] : removableImport(context, callee);
    context.report({
      node: asNode(record),
      messageId: 'autoRunMain',
      fix: (fixer: Fixer) => [
        fixer.replaceTextRange([...rangeOf(record)], replacement),
        ...remove.map(([start, end]) => fixer.removeRange([start, end])),
      ],
    });
    return true;
  };
  return (record) => {
    if (record['type'] !== 'CallExpression') return false;
    const callee = record['callee'];
    const args = argumentsOf(record);
    if (isRecord(callee) && runMainLocal(context, callee) !== undefined) {
      if (
        args.length === 0 ||
        args.length > 2 ||
        args.some((arg) => arg['type'] === 'SpreadElement')
      ) {
        context.report({ node: asNode(record), messageId: 'fallbackRunMain' });
        return true;
      }
      const operand = args[0];
      if (operand === undefined) return false;
      return report(record, callee, operand, runText(env, operand, args[1]));
    }
    const operand = pipeCallback(context, record);
    if (operand === undefined || args.length < 1) return false;
    if (isRecord(callee) && callee['type'] === 'Identifier' && args.length < 2) return false;
    if (!isRecord(callee)) return false;
    const callback = args.at(-1);
    if (callback === undefined) return false;
    if (runMainLocal(context, callback) === undefined) return false;
    const innerArgs = args.slice(0, -1);
    const inner =
      callee['type'] === 'MemberExpression'
        ? `${env.textOf(operand)}.pipe(${innerArgs.map(env.textOf).join(', ')})`
        : `${env.textOf(callee)}(${innerArgs.map(env.textOf).join(', ')})`;
    return report(record, callback, operand, `${env.emitted('runMain')}(${inner})`);
  };
}
