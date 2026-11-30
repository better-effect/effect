import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { MCWA_GLOBALS } from './core-mcwa-only/mcwa-globals.ts';
import { isNodeModule } from './core-mcwa-only/node-modules.ts';

/** Node types in which an identifier is a type, not a value, reference. */
const TYPE_POSITIONS: ReadonlySet<string> = new Set([
  'TSTypeReference',
  'TSTypeQuery',
  'TSTypeAnnotation',
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
  'TSTypeParameterInstantiation',
  'TSTypeParameterDeclaration',
  'TSImportType',
  'TSTypePredicate',
  'TSInterfaceHeritage',
  'TSClassImplements',
  'TSTypeOperator',
  'TSModuleDeclaration',
]);

function inTypePosition(identifier: NodeRecord): boolean {
  let current = parentOf(identifier);
  while (current !== undefined) {
    if (TYPE_POSITIONS.has(String(current['type']))) return true;
    current = parentOf(current);
  }
  return false;
}

function isTypeofOperand(identifier: NodeRecord): boolean {
  const parent = parentOf(identifier);
  return (
    parent?.['type'] === 'UnaryExpression' &&
    parent['operator'] === 'typeof' &&
    parent['argument'] === identifier
  );
}

/** Source literal of an import-like node that must be judged, or undefined. */
function judgedSource(node: NodeRecord): NodeRecord | undefined {
  const source = node['source'];
  if (!isRecord(source) || typeof source['value'] !== 'string') return undefined;
  if (node['importKind'] === 'type' || node['exportKind'] === 'type') return undefined;
  const specifiers = node['specifiers'];
  if (
    node['type'] === 'ImportDeclaration' &&
    Array.isArray(specifiers) &&
    specifiers.length > 0 &&
    (specifiers as readonly unknown[]).every(
      (specifier) => isRecord(specifier) && specifier['importKind'] === 'type',
    )
  ) {
    return undefined;
  }
  return source;
}

/** Extra global names allowed in addition to the MCWA allow-list; empty by default. */
export const DEFAULT_ALLOW: readonly string[] = [];

/** Options of `core-mcwa-only`. */
export interface CoreMcwaOnlyOptions {
  /** Extra global names allowed in addition to the allow-list. */
  readonly allow: readonly string[];
}

/** Default options (stub: the visitor is empty until GREEN, T-981). */
export const DEFAULT_CORE_MCWA_ONLY_OPTIONS: CoreMcwaOnlyOptions = { allow: DEFAULT_ALLOW };

/** Reports a global outside the WinterTC Minimum Common Web API and imports of Node modules. */
export const coreMcwaOnlyRule: YagniRule = defineYagniRule({
  name: 'core-mcwa-only',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { allow: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report non-MCWA globals and Node imports in core.' },
    messages: {
      nonMcwaGlobal:
        '`{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it. Fix: use the listed web API, or move the code out of core.',
      nonMcwaImport:
        '`{{source}}` is a Node module, which core must not import. Fix: use a web API, or move the code out of core.',
    },
  },
  defaultOptions: [DEFAULT_CORE_MCWA_ONLY_OPTIONS],
  createOnce: (context) => {
    let allowed: ReadonlySet<string> = new Set(MCWA_GLOBALS);

    const checkSource = (node: NodeRecord): void => {
      const source = judgedSource(node);
      if (source !== undefined && isNodeModule(String(source['value']))) {
        context.report({
          node: asNode(source),
          messageId: 'nonMcwaImport',
          data: { source: String(source['value']) },
        });
      }
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [CoreMcwaOnlyOptions]>(context, [
          DEFAULT_CORE_MCWA_ONLY_OPTIONS,
        ]);
        allowed = new Set([...MCWA_GLOBALS, ...options.allow]);
      },
      Program(): void {
        const through = context.sourceCode.scopeManager.globalScope?.through ?? [];
        const seen = new Set<unknown>();
        for (const reference of through) {
          const identifier = reference.identifier as unknown as NodeRecord;
          const name = String(identifier['name']);
          if (seen.has(identifier) || allowed.has(name)) continue;
          seen.add(identifier);
          if (inTypePosition(identifier) || isTypeofOperand(identifier)) continue;
          context.report({ node: asNode(identifier), messageId: 'nonMcwaGlobal', data: { name } });
        }
      },
      ImportDeclaration(node: Node): void {
        checkSource(asRecord(node));
      },
      ExportNamedDeclaration(node: Node): void {
        checkSource(asRecord(node));
      },
      ExportAllDeclaration(node: Node): void {
        checkSource(asRecord(node));
      },
      ImportExpression(node: Node): void {
        checkSource(asRecord(node));
      },
    };
  },
});
