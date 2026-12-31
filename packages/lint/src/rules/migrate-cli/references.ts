import type { Context, Variable } from '@oxlint/plugins';
import {
  descendantsInOrder,
  identifierName,
  isInside,
  isMemberPropertyName,
  isPlainPropertyKey,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { scopeOf, variableNamed } from '../../kit/imports.ts';
import { declaredVariablesAt } from '../../kit/node-guards.ts';
import { cliCallOf, declaratorBoundTo } from './bindings.ts';
import type { CliBindings } from './bindings.ts';

export interface ReadSources {
  readonly declarators: readonly NodeRecord[];
  readonly statements: readonly NodeRecord[];
  readonly roots: readonly NodeRecord[];
  readonly retained: readonly NodeRecord[];
}

export interface OutsideReads {
  readonly hasMake: boolean;
  readonly fallbacks: readonly NodeRecord[];
}

interface Uses {
  readonly configs: NodeRecord[];
  readonly children: NodeRecord[];
  readonly handlers: NodeRecord[];
}

interface Allowed {
  readonly regions: readonly NodeRecord[];
  readonly opaque: readonly NodeRecord[];
}

interface Access {
  readonly top: NodeRecord;
  readonly path: readonly string[];
}

const HANDLER_FUNCTIONS: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
]);

const LINKS: ReadonlyMap<string, { readonly from: string; readonly name: string }> = new Map([
  ['MemberExpression', { from: 'object', name: 'property' }],
  ['TSQualifiedName', { from: 'left', name: 'right' }],
]);

function startOf(node: NodeRecord): number {
  return rangeOf(node)[0];
}

function isNameOnly(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (isMemberPropertyName(node, parent)) return true;
  return isPlainPropertyKey(node, parent) && parent?.['shorthand'] !== true;
}

export function isLostWhenMoved(
  context: Context,
  identifier: NodeRecord,
  expression: NodeRecord,
): boolean {
  const name = identifierName(identifier);
  if (name === undefined || isNameOnly(identifier)) return false;
  const variable = variableNamed(scopeOf(context, identifier), name);
  const declaredAt: unknown = variable?.defs.at(0)?.name;
  if (isRecord(declaredAt) && isInside(declaredAt, expression)) return false;
  return name === 'deps' || isBoundBelowModule(variable);
}

function isBoundBelowModule(variable: Variable | undefined): boolean {
  if (variable === undefined || variable.defs.length === 0) return false;
  const kind = variable.scope.type;
  return kind !== 'module' && kind !== 'global';
}

function addMakeUses(uses: Uses, call: NodeRecord): void {
  const args = nodesOf(call['arguments']);
  const handler = args.at(-1);
  if (handler !== undefined && HANDLER_FUNCTIONS.has(String(handler['type']))) {
    uses.handlers.push(handler);
  }
  const config = args[1];
  if (config?.['type'] !== 'ObjectExpression') return;
  for (const property of nodesOf(config['properties'])) {
    const value = property['value'];
    if (isRecord(value) && value['type'] === 'Identifier') uses.configs.push(value);
  }
}

function addChildUses(uses: Uses, call: NodeRecord): void {
  const lists = nodesOf(call['arguments']).filter((node) => node['type'] === 'ArrayExpression');
  for (const list of lists) {
    const elements = nodesOf(list['elements']);
    uses.children.push(...elements.filter((node) => node['type'] === 'Identifier'));
  }
}

function usesIn(context: Context, program: NodeRecord, bindings: CliBindings): Uses {
  const uses: Uses = { configs: [], children: [], handlers: [] };
  for (const node of descendantsInOrder(program)) {
    const member = cliCallOf(context, bindings, node);
    if (member?.module !== 'Command') continue;
    if (member.member === 'make') addMakeUses(uses, node);
    if (member.member === 'withSubcommands') addChildUses(uses, node);
  }
  return uses;
}

function variableOf(context: Context, node: NodeRecord): Variable | undefined {
  return declaredVariablesAt(context.sourceCode, node)[0];
}

function readsOf(variable: Variable, declaredAt: NodeRecord | undefined): readonly NodeRecord[] {
  const own = declaredAt === undefined ? undefined : startOf(declaredAt);
  return variable.references
    .map((reference): unknown => reference.identifier)
    .filter(isRecord)
    .filter((identifier) => startOf(identifier) !== own);
}

function declaratorReads(context: Context, declarator: NodeRecord): readonly NodeRecord[] {
  const variable = variableOf(context, declarator);
  const id = declarator['id'];
  return variable === undefined || !isRecord(id) ? [] : readsOf(variable, id);
}

function constructorIn(
  context: Context,
  bindings: CliBindings,
  declarator: NodeRecord,
): NodeRecord | undefined {
  const init = declarator['init'];
  if (!isRecord(init)) return undefined;
  for (const node of [init, ...descendantsInOrder(init)]) {
    const member = cliCallOf(context, bindings, node);
    const isFlag = member !== undefined && member.module !== 'Command';
    if (isFlag && !member.member.startsWith('with') && isRecord(node['callee'])) {
      return node['callee'];
    }
  }
  return undefined;
}

function flagReads(
  context: Context,
  bindings: CliBindings,
  declarator: NodeRecord,
  configs: ReadonlySet<number>,
): NodeRecord | undefined {
  const reads = declaratorReads(context, declarator);
  const inConfig = reads.filter((node) => configs.has(startOf(node)));
  if (inConfig.length === reads.length && inConfig.length <= 1) return undefined;
  return constructorIn(context, bindings, declarator);
}

function commandReads(
  context: Context,
  declarators: readonly NodeRecord[],
  allowed: ReadonlySet<number>,
): readonly NodeRecord[] {
  return declarators.flatMap((declarator) =>
    declaratorReads(context, declarator).filter((node) => !allowed.has(startOf(node))),
  );
}

function accessFrom(identifier: NodeRecord): Access {
  const path: string[] = [];
  let top = identifier;
  for (;;) {
    const parent = parentOf(top);
    const link = parent === undefined ? undefined : LINKS.get(String(parent['type']));
    if (parent === undefined || link === undefined || parent[link.from] !== top) {
      return { top, path };
    }
    path.push(nameOrValueOf(parent[link.name]) ?? '');
    top = parent;
  }
}

function isTypeOnly(specifier: NodeRecord, declaration: NodeRecord): boolean {
  return specifier['importKind'] === 'type' || declaration['importKind'] === 'type';
}

function cliSpecifiers(bindings: CliBindings): readonly NodeRecord[] {
  return nodesOf(bindings.program['body']).flatMap((declaration) => {
    if (declaration['type'] !== 'ImportDeclaration') return [];
    return nodesOf(declaration['specifiers']).filter((specifier) => {
      const local = identifierName(specifier['local']);
      if (local === undefined || isTypeOnly(specifier, declaration)) return false;
      return bindings.imports.has(local);
    });
  });
}

function namesMake(bindings: CliBindings, specifier: NodeRecord, access: Access): boolean {
  const entry = bindings.imports.get(identifierName(specifier['local']) ?? '');
  if (entry === undefined || !access.path.includes('make')) return false;
  return (
    entry.imported === 'Command' ||
    entry.source.endsWith('/Command') ||
    access.path.includes('Command')
  );
}

function isHandled(node: NodeRecord, allowed: Allowed): boolean {
  return (
    allowed.regions.some((region) => isInside(node, region)) &&
    !allowed.opaque.some((part) => isInside(node, part))
  );
}

function cliReads(context: Context, bindings: CliBindings, allowed: Allowed): OutsideReads {
  const fallbacks: NodeRecord[] = [];
  let hasMake = false;
  for (const specifier of cliSpecifiers(bindings)) {
    const variable = variableOf(context, specifier);
    if (variable === undefined) continue;
    for (const identifier of readsOf(variable, undefined)) {
      const access = accessFrom(identifier);
      hasMake ||= namesMake(bindings, specifier, access);
      if (!isHandled(access.top, allowed)) fallbacks.push(access.top);
    }
  }
  return { hasMake, fallbacks };
}

export function readsOutside(
  context: Context,
  program: NodeRecord,
  bindings: CliBindings,
  sources: ReadSources,
): OutsideReads {
  const uses = usesIn(context, program, bindings);
  const flagConsts = new Set(
    uses.configs
      .map((node) => declaratorBoundTo(context, node))
      .filter((node): node is NodeRecord => node !== undefined),
  );
  const cli = cliReads(context, bindings, {
    regions: [...sources.declarators, ...flagConsts, ...sources.statements],
    opaque: [...uses.handlers, ...sources.retained],
  });
  const configs = new Set(uses.configs.map(startOf));
  const flagFallbacks = [...flagConsts]
    .map((declarator) => flagReads(context, bindings, declarator, configs))
    .filter((node): node is NodeRecord => node !== undefined);
  const allowed = new Set([...uses.children, ...sources.roots].map(startOf));
  return {
    hasMake: cli.hasMake,
    fallbacks: [
      ...cli.fallbacks,
      ...flagFallbacks,
      ...commandReads(context, sources.declarators, allowed),
    ],
  };
}
