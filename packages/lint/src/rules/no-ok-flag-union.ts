import type { Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, isRecord, nameOrValueOf, nodesOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

const RULE_NAME = 'no-ok-flag-union';
const MIN_FLAGGED = 2;

function unionMembers(type: unknown): readonly NodeRecord[] {
  if (!isRecord(type)) return [];
  if (type['type'] === 'TSParenthesizedType') return unionMembers(type['typeAnnotation']);
  if (type['type'] === 'TSUnionType') return nodesOf(type['types']).flatMap(unionMembers);
  return [type];
}

function isBooleanLiteral(type: unknown): boolean {
  if (!isRecord(type) || type['type'] !== 'TSLiteralType') return false;
  const literal = type['literal'];
  return isRecord(literal) && typeof literal['value'] === 'boolean';
}

function isOkFlag(member: NodeRecord): boolean {
  if (member['type'] !== 'TSPropertySignature' || member['computed'] === true) return false;
  if (nameOrValueOf(member['key']) !== 'ok') return false;
  const annotation = member['typeAnnotation'];
  return isRecord(annotation) && isBooleanLiteral(annotation['typeAnnotation']);
}

function hasOkFlag(type: NodeRecord): boolean {
  return type['type'] === 'TSTypeLiteral' && nodesOf(type['members']).some(isOkFlag);
}

export const noOkFlagUnionRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'suggestion',
      schema: [],
      docs: { description: 'Report a local result type built from an `ok` flag.' },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      TSTypeAliasDeclaration(node: Node): void {
        const alias = asRecord(node);
        const id = alias['id'];
        if (!isRecord(id)) return;
        const flagged = unionMembers(alias['typeAnnotation']).filter(hasOkFlag);
        if (flagged.length < MIN_FLAGGED) return;
        const name = nameOrValueOf(id) ?? '';
        context.report({ node: asNode(id), messageId: 'okFlagUnion', data: { name } });
      },
    }),
  }),
);
