import type { TypeChecker } from 'typescript';
import type { Context, Fixer, Node } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  descendantNodes,
  identifierName,
  isRecord,
  nodesOf,
  parentOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { collectEffectBindings, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { isProgramNode } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';
import { guideURL } from '../mapping.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import {
  checkerOf,
  isNestedInOptionReference,
  isOptionLike,
  isOptionTypeReference,
  optionNamesOf,
  scanOf,
  typeOfNode,
  typeReferenceFinding,
} from './migrate-option/representation.ts';
import type { Finding, Scan } from './migrate-option/representation.ts';
import {
  bridgeFinding,
  extractFinding,
  isBridgeMember,
  isExtractMember,
} from './migrate-option/bridges.ts';
import type { BridgeMember, ExtractMember } from './migrate-option/bridges.ts';
import { getOrElseFinding, matchFinding, valueCallFinding } from './migrate-option/rewrites.ts';

type ValueMember = 'some' | 'none' | 'isSome' | 'isNone';
type OptionMember = ValueMember | BridgeMember | ExtractMember | 'match' | 'getOrElse';

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=']);
const LOGICAL: ReadonlySet<string> = new Set(['&&', '||']);
const NEVER_OPTION: ReadonlySet<string> = new Set([
  'ArrayExpression',
  'ArrowFunctionExpression',
  'BinaryExpression',
  'ClassExpression',
  'FunctionExpression',
  'Literal',
  'ObjectExpression',
  'TemplateLiteral',
  'UnaryExpression',
  'UpdateExpression',
]);

function isValueMember(member: string): member is ValueMember {
  return member === 'some' || member === 'none' || member === 'isSome' || member === 'isNone';
}

function isOptionMember(member: string): member is OptionMember {
  if (isValueMember(member) || member === 'match' || member === 'getOrElse') return true;
  return isBridgeMember(member) || isExtractMember(member);
}

function optionMemberOf(
  bindings: ReadonlyMap<string, EffectBinding>,
  node: unknown,
): OptionMember | undefined {
  if (!isRecord(node)) return undefined;
  const used = resolveEffectMember(asNode(node), bindings);
  return used?.module === 'Option' && isOptionMember(used.member) ? used.member : undefined;
}

function isCallee(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return parent?.['type'] === 'CallExpression' && parent['callee'] === node;
}

function testOperands(node: NodeRecord): readonly NodeRecord[] {
  const test = node['test'];
  return isRecord(test) ? [test] : [];
}

function negatedOperands(node: NodeRecord): readonly NodeRecord[] {
  const argument = node['argument'];
  return node['operator'] === '!' && isRecord(argument) ? [argument] : [];
}

function operatorOperands(node: NodeRecord, operators: ReadonlySet<string>): readonly NodeRecord[] {
  const operator = node['operator'];
  return typeof operator === 'string' && operators.has(operator)
    ? nodesOf([node['left'], node['right']])
    : [];
}

function truthinessOperands(node: NodeRecord): readonly NodeRecord[] {
  if (node['type'] === 'IfStatement' || node['type'] === 'ConditionalExpression') {
    return testOperands(node);
  }
  if (node['type'] === 'UnaryExpression') return negatedOperands(node);
  if (node['type'] === 'BinaryExpression') return operatorOperands(node, COMPARISONS);
  if (node['type'] === 'LogicalExpression') return operatorOperands(node, LOGICAL);
  return [];
}

function declaredOptionOperand(scan: Scan, node: NodeRecord): NodeRecord | undefined {
  return truthinessOperands(node).find(
    (candidate) =>
      candidate['type'] === 'Identifier' && scan.optionNames.has(identifierName(candidate) ?? ''),
  );
}

function typedOptionOperand(
  scan: Scan,
  checker: TypeChecker,
  node: NodeRecord,
): NodeRecord | undefined {
  return truthinessOperands(node).find((candidate) => {
    if (NEVER_OPTION.has(String(candidate['type']))) return false;
    const type = typeOfNode(scan, candidate);
    return type !== undefined && isOptionLike(checker, type);
  });
}

function truthinessFinding(scan: Scan, node: NodeRecord): Finding | undefined {
  const checker = checkerOf(scan);
  const operand =
    checker === undefined
      ? declaredOptionOperand(scan, node)
      : typedOptionOperand(scan, checker, node);
  return operand === undefined
    ? undefined
    : { node: operand, messageId: 'fallbackTruthiness', truthiness: true };
}

function callFinding(scan: Scan, node: NodeRecord): Finding | undefined {
  const member = optionMemberOf(scan.bindings, node['callee']);
  if (member === undefined) return undefined;
  if (member === 'match') return matchFinding(scan, node);
  if (member === 'getOrElse') return getOrElseFinding(scan, node);
  if (isBridgeMember(member)) return bridgeFinding(scan, node, member);
  if (isExtractMember(member)) return extractFinding(scan, node, member);
  return valueCallFinding(scan, node, member);
}

function memberFinding(scan: Scan, node: NodeRecord): Finding | undefined {
  if (isCallee(node) || optionMemberOf(scan.bindings, node) === undefined) return undefined;
  return { node, messageId: 'fallbackShape' };
}

function expressionFinding(scan: Scan, node: NodeRecord): Finding | undefined {
  if (node['type'] === 'CallExpression') return callFinding(scan, node);
  if (node['type'] === 'MemberExpression') return memberFinding(scan, node);
  const truthiness = truthinessFinding(scan, node);
  return truthiness;
}

function findingsForNode(scan: Scan, node: NodeRecord): readonly Finding[] {
  if (isOptionTypeReference(scan, node)) {
    return isNestedInOptionReference(scan, node) ? [] : [typeReferenceFinding(scan, node)];
  }
  const finding = expressionFinding(scan, node);
  return finding === undefined ? [] : [finding];
}

function collectFindings(context: Context, program: Node): readonly Finding[] {
  if (!isProgramNode(program)) return [];
  const nodes = descendantNodes(asRecord(program));
  const base = scanOf(context, collectEffectBindings(program));
  const scan =
    base.typed === undefined ? { ...base, optionNames: optionNamesOf(base, nodes) } : base;
  const found = nodes.flatMap((node) => findingsForNode(scan, node));
  if (!found.some((finding) => finding.truthiness === true)) return found;
  return found.map((finding) =>
    finding.truthiness === true
      ? { node: finding.node, messageId: finding.messageId, truthiness: true }
      : { node: finding.node, messageId: finding.messageId },
  );
}

export const migrateOptionRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-option',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Replace Effect Option with T | undefined, or with a some/none data union.',
        url: guideURL('rule-migrate-option'),
      },
      messages: messagesOf('migrate-option'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      'Program:exit'(program: Node): void {
        for (const finding of collectFindings(context, program)) {
          const edit = finding.edit;
          context.report({
            node: asNode(finding.node),
            messageId: finding.messageId,
            ...(edit === undefined
              ? {}
              : {
                  fix: (fixer: Fixer) => fixer.replaceTextRange([edit.start, edit.end], edit.text),
                }),
          });
        }
      },
    }),
  }),
);
