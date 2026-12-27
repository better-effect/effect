import type { Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, identifierName, isRecord, nameOrValueOf, nodesOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { exportCallees, exportSourceTest } from '../kit/export-calls.ts';
import { DEFAULT_UNWRAP_MODULES } from './unwrap-at-edges.ts';

export interface NoUnwrapAliasOptions {
  readonly unwrapModules: readonly string[];
}

export const DEFAULT_NO_UNWRAP_ALIAS_OPTIONS: NoUnwrapAliasOptions = Object.freeze({
  unwrapModules: DEFAULT_UNWRAP_MODULES,
});

const RULE_NAME = 'no-unwrap-alias';
const UNWRAP = 'unwrap';

interface Origins {
  readonly isUnwrap: (value: unknown) => boolean;
  readonly exportsUnwrap: (source: string) => boolean;
}

const NO_ORIGINS: Origins = Object.freeze({
  isUnwrap: () => false,
  exportsUnwrap: () => false,
});

function boundTargets(declarator: NodeRecord): readonly NodeRecord[] {
  const target = declarator['id'];
  if (!isRecord(target)) return [];
  if (target['type'] !== 'ObjectPattern') return [target];
  return nodesOf(target['properties']).flatMap((property) => {
    const value = property['value'];
    const bound = isRecord(value) && value['type'] === 'AssignmentPattern' ? value['left'] : value;
    return isRecord(bound) ? [bound] : [];
  });
}

function renamedConstants(declaration: unknown, origins: Origins): readonly NodeRecord[] {
  if (!isRecord(declaration) || declaration['type'] !== 'VariableDeclaration') return [];
  return nodesOf(declaration['declarations'])
    .flatMap(boundTargets)
    .filter((target) => identifierName(target) !== undefined && origins.isUnwrap(target));
}

function renamedSpecifiers(statement: NodeRecord, origins: Origins): readonly NodeRecord[] {
  const source = nameOrValueOf(statement['source']);
  const namesUnwrap = (local: unknown): boolean =>
    source === undefined
      ? origins.isUnwrap(local)
      : origins.exportsUnwrap(source) && nameOrValueOf(local) === UNWRAP;
  return nodesOf(statement['specifiers'])
    .filter((specifier) => specifier['exportKind'] !== 'type' && namesUnwrap(specifier['local']))
    .map((specifier) => specifier['exported'])
    .filter(isRecord);
}

export const noUnwrapAliasRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: {
            unwrapModules: { type: 'array', items: { type: 'string', minLength: 1 } },
          },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report an export of unwrap under another name.' },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULT_NO_UNWRAP_ALIAS_OPTIONS],
    createOnce: (context) => {
      let origins = NO_ORIGINS;
      return {
        Program(program: Node): void {
          const [{ unwrapModules: modules }] = readOptions<readonly [NoUnwrapAliasOptions]>(
            context,
            [DEFAULT_NO_UNWRAP_ALIAS_OPTIONS],
          );
          origins = {
            isUnwrap: exportCallees(context, program, {
              name: UNWRAP,
              modules,
              followsRuntimeValue: true,
            }),
            exportsUnwrap: exportSourceTest(context, modules),
          };
        },
        ExportNamedDeclaration(node: Node): void {
          const statement = asRecord(node);
          if (statement['exportKind'] === 'type') return;
          const exported = [
            ...renamedConstants(statement['declaration'], origins),
            ...renamedSpecifiers(statement, origins),
          ];
          for (const target of exported) {
            const name = nameOrValueOf(target);
            if (name === undefined || name === UNWRAP) continue;
            context.report({ node: asNode(target), messageId: 'unwrapAlias', data: { name } });
          }
        },
      };
    },
  }),
);
