import type { Context, Fixer } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { importedNames, resolvesToImport, scopeOf } from '../../kit/imports.ts';
import type { ImportedName } from '../../kit/imports.ts';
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

function importedBinding(context: Context, identifier: NodeRecord): ImportedName | undefined {
  if (identifier['type'] !== 'Identifier') return undefined;
  const local = identifierName(identifier);
  if (local === undefined || !resolvesToImport(scopeOf(context, identifier), local))
    return undefined;
  const program = programOf(identifier);
  if (program === undefined) return undefined;
  const imported = importedNames(asNode(program)).get(local);
  return imported !== undefined && isPlatform(imported.source) ? imported : undefined;
}

function directRunMainLocal(context: Context, callee: NodeRecord): string | undefined {
  const imported = importedBinding(context, callee);
  if (imported?.imported !== 'runMain' || !imported.source.endsWith('/NodeRuntime'))
    return undefined;
  return identifierName(callee);
}

function memberRunMainLocal(context: Context, callee: NodeRecord): string | undefined {
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  if (identifierName(callee['property']) !== 'runMain' || !isRecord(callee['object']))
    return undefined;
  const root = callee['object'];
  const imported = importedBinding(context, root);
  if (imported?.imported !== 'NodeRuntime' && imported?.imported !== '*') return undefined;
  return identifierName(root);
}

export function runMainLocal(context: Context, callee: NodeRecord): string | undefined {
  return directRunMainLocal(context, callee) ?? memberRunMainLocal(context, callee);
}

function memberPipeInput(callee: NodeRecord): NodeRecord | undefined {
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  return identifierName(callee['property']) === 'pipe' && isRecord(callee['object'])
    ? callee['object']
    : undefined;
}

function functionPipeInput(
  context: Context,
  callee: NodeRecord,
  args: readonly NodeRecord[],
): NodeRecord | undefined {
  if (callee['type'] !== 'Identifier' || identifierName(callee) !== 'pipe') return undefined;
  const program = programOf(callee);
  if (program === undefined) return undefined;
  const imported = importedNames(asNode(program)).get('pipe');
  return imported?.source === 'effect' &&
    imported.imported === 'pipe' &&
    resolvesToImport(scopeOf(context, callee), 'pipe')
    ? args[0]
    : undefined;
}

function pipeCallback(context: Context, call: NodeRecord): NodeRecord | undefined {
  const args = argumentsOf(call);
  const last = args.at(-1);
  if (last === undefined || runMainLocal(context, last) === undefined) return undefined;
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  return memberPipeInput(callee) ?? functionPipeInput(context, callee, args);
}

function mainRoot(callee: NodeRecord): NodeRecord | undefined {
  if (callee['type'] === 'Identifier') return callee;
  return callee['type'] === 'MemberExpression' && isRecord(callee['object'])
    ? callee['object']
    : undefined;
}

function importSpecifierFor(context: Context, root: NodeRecord): NodeRecord | undefined {
  const variable = declaredVariablesAt(context.sourceCode, root)[0];
  if (variable?.references.length !== 1) return undefined;
  const specifier = variable.defs[0]?.node;
  if (!isRecord(specifier)) return undefined;
  const declaration = parentOf(specifier);
  return declaration?.['type'] === 'ImportDeclaration' ? specifier : undefined;
}

function removableImport(
  context: Context,
  callee: NodeRecord,
): readonly (readonly [number, number])[] {
  const root = mainRoot(callee);
  if (root === undefined || identifierName(root) === undefined) return [];
  const specifier = importSpecifierFor(context, root);
  if (specifier === undefined) return [];
  const declaration = parentOf(specifier);
  if (declaration?.['type'] !== 'ImportDeclaration') return [];
  return [importRemoval(declaration, specifier, context.sourceCode.text)];
}

function reportOption(property: NodeRecord | undefined): boolean | undefined {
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

function optionsReport(node: NodeRecord | undefined): boolean | undefined {
  if (node === undefined) return false;
  if (node['type'] !== 'ObjectExpression' || !Array.isArray(node['properties'])) return undefined;
  const properties = nodesOf(node['properties']);
  if (properties.length === 0) return false;
  return properties.length === 1 ? reportOption(properties[0]) : undefined;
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
  const checkDirect = (record: NodeRecord): boolean => {
    const callee = record['callee'];
    if (!isRecord(callee) || runMainLocal(context, callee) === undefined) return false;
    const args = argumentsOf(record);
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
  };
  const checkPipe = (record: NodeRecord): boolean => {
    const operand = pipeCallback(context, record);
    if (operand === undefined) return false;
    const callee = record['callee'];
    const args = argumentsOf(record);
    if (!isRecord(callee)) return false;
    if (callee['type'] === 'Identifier' && args.length < 2) return false;
    const callback = args.at(-1);
    if (callback === undefined || runMainLocal(context, callback) === undefined) return false;
    const innerArgs = args.slice(0, -1);
    const inner = pipeText(env, callee, operand, innerArgs);
    return report(record, callback, operand, `${env.emitted('runMain')}(${inner})`);
  };
  return (record) => {
    return record['type'] === 'CallExpression' && (checkDirect(record) || checkPipe(record));
  };
}

function pipeText(
  env: RunEnv,
  callee: NodeRecord,
  operand: NodeRecord,
  args: readonly NodeRecord[],
): string {
  const innerArgs = args.map(env.textOf).join(', ');
  return callee['type'] === 'MemberExpression'
    ? `${env.textOf(operand)}.pipe(${innerArgs})`
    : `${env.textOf(callee)}(${innerArgs})`;
}
