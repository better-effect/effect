import type { Context } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { beCallee } from '../../kit/better-effect-imports.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { isImportedCallee, scopeOf, variableNamed } from '../../kit/imports.ts';

export const OP_MAKERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  core: Object.freeze([
    'all',
    'allSettled',
    'any',
    'asResult',
    'idempotent',
    'map',
    'mapError',
    'orElse',
    'provide',
    'race',
    'recover',
    'resource',
    'settle',
    'shield',
    'tap',
    'timeout',
  ]),
  schedule: Object.freeze(['retry']),
});

const OP_BUILDERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  core: Object.freeze(['op', 'airlock']),
});

export interface OpFormContext {
  readonly context: Context;
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
}

function callsOneOf(
  callee: unknown,
  table: Readonly<Record<string, readonly string[]>>,
  forms: OpFormContext,
): boolean {
  const found = beCallee(callee, forms.names, forms.namespaces);
  if (found === undefined || !isRecord(callee)) return false;
  return table[found.pkg]?.includes(found.name) === true && isImportedCallee(forms.context, callee);
}

function isMadeOp(node: unknown, forms: OpFormContext): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const callee = node['callee'];
  if (callsOneOf(callee, OP_MAKERS, forms)) return true;
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return false;
  return callsOneOf(callee['callee'], OP_BUILDERS, forms);
}

function constInitializer(identifier: NodeRecord, context: Context): unknown {
  const variable = variableNamed(scopeOf(context, identifier), String(identifier['name']));
  const definition: unknown = variable?.defs[0];
  if (!isRecord(definition) || definition['type'] !== 'Variable') return undefined;
  const declaration = definition['parent'];
  const declarator = definition['node'];
  if (!isRecord(declaration) || declaration['kind'] !== 'const' || !isRecord(declarator)) {
    return undefined;
  }
  const id = declarator['id'];
  return isRecord(id) && id['type'] === 'Identifier' ? declarator['init'] : undefined;
}

export function isOpForm(node: NodeRecord, forms: OpFormContext): boolean {
  if (node['type'] !== 'Identifier') return isMadeOp(node, forms);
  return isMadeOp(constInitializer(node, forms.context), forms);
}
