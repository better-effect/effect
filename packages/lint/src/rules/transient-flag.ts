import type { Context, Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, isRecord, nameOrValueOf, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { returnedClassCallees } from '../kit/classify-returns.ts';
import { createCoreImports } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isDeadlockName, isNamedErrorCall, taggedHeritage } from '../kit/failure-tag.ts';
import { isImportedCallee } from '../kit/imports.ts';
import { bindingOf, localBindingOf, membersOf, nodeKey, unwrapped } from '../kit/local-binding.ts';

const RULE_NAME = 'transient-flag';

const FLAG = 'transient';

const INLINE_CLASS = 'this class';

interface Target {
  readonly name: string;
  readonly at: NodeRecord;
  readonly subject: NodeRecord;
}

interface ImportNames {
  names: ReadonlyMap<string, BeName>;
  namespaces: ReadonlyMap<string, string>;
}

type Flag = 'transient' | 'lasting' | 'undeclared';

function isClass(node: NodeRecord): boolean {
  return node['type'] === 'ClassDeclaration' || node['type'] === 'ClassExpression';
}

function idName(id: unknown): string | undefined {
  return isRecord(id) && id['type'] === 'Identifier' ? String(id['name']) : undefined;
}

function targetOf(context: Context, callee: unknown): Target | undefined {
  const node = unwrapped(callee);
  if (node === undefined) return undefined;
  if (node['type'] === 'ClassExpression') return { name: INLINE_CLASS, at: node, subject: node };
  const binding = localBindingOf(context, node);
  if (binding === undefined) return undefined;
  const id = binding.owner['id'];
  const name = idName(id);
  const subject = binding.value;
  const isSubject = isClass(subject) || subject['type'] === 'CallExpression';
  return name === undefined || !isRecord(id) || !isSubject ? undefined : { name, at: id, subject };
}

function literalFlag(node: unknown): Flag | undefined {
  const value = unwrapped(node);
  if (value?.['type'] !== 'Literal' || typeof value['value'] !== 'boolean') return undefined;
  return value['value'] ? 'transient' : 'lasting';
}

function keyTextOf(member: NodeRecord): string | undefined {
  const key = member['key'];
  return member['computed'] === true ? stringTextOf(key) : nameOrValueOf(key);
}

function emitsNothing(member: NodeRecord): boolean {
  return (
    member['declare'] === true ||
    member['abstract'] === true ||
    String(member['type']).startsWith('TSAbstract')
  );
}

function decisionOf(member: NodeRecord): Flag | undefined {
  if (member['static'] === true || emitsNothing(member)) return undefined;
  if (keyTextOf(member) !== FLAG) return undefined;
  if (member['type'] === 'MethodDefinition') return 'undeclared';
  if (member['type'] !== 'PropertyDefinition') return undefined;
  return literalFlag(member['value']) ?? 'undeclared';
}

function ownDecision(cls: NodeRecord): Flag | undefined {
  for (const member of membersOf(cls['body'])) {
    const decision = decisionOf(member);
    if (decision !== undefined) return decision;
  }
  return undefined;
}

function messageKeyOf(flag: Flag | undefined, name: string): string | undefined {
  if (flag === 'undeclared') return 'transientUndeclared';
  return flag === 'transient' && isDeadlockName(name) ? 'transientDeadlock' : undefined;
}

function createTransientFlag(context: Context) {
  const imports = createCoreImports(context);
  const state: ImportNames = { names: new Map(), namespaces: new Map() };
  let reported = new Set<string>();

  function isCoreCallee(call: NodeRecord | undefined): boolean {
    const callee = call?.['callee'];
    return isRecord(callee) && isImportedCallee(context, callee);
  }

  function isCoreNamedError(expression: NodeRecord): boolean {
    if (isNamedErrorCall(expression, state.names, state.namespaces))
      return isCoreCallee(expression);
    const factory = unwrapped(expression['callee']);
    const isFactory =
      factory !== undefined && isNamedErrorCall(factory, state.names, state.namespaces);
    return isFactory && isCoreCallee(factory);
  }

  function flagFromBase(cls: NodeRecord, seen: Set<string>): Flag | undefined {
    const base = unwrapped(cls['superClass']);
    if (base === undefined) return 'undeclared';
    if (base['type'] === 'CallExpression') {
      const heritage = taggedHeritage(cls, state.names, state.namespaces);
      return isCoreCallee(heritage) ? 'undeclared' : undefined;
    }
    if (base['type'] !== 'Identifier') return undefined;
    const binding = bindingOf(context, base);
    if (binding.kind === 'unbound') return 'undeclared';
    return binding.kind === 'local' ? flagOf(binding.value, seen) : undefined;
  }

  function flagOf(subject: NodeRecord, seen: Set<string>): Flag | undefined {
    if (!isClass(subject)) {
      const isFactory = subject['type'] === 'CallExpression' && isCoreNamedError(subject);
      return isFactory ? 'undeclared' : undefined;
    }
    const key = nodeKey(subject);
    if (seen.has(key)) return undefined;
    seen.add(key);
    return ownDecision(subject) ?? flagFromBase(subject, seen);
  }

  function reportTarget(target: Target): void {
    const key = nodeKey(target.at);
    if (reported.has(key)) return;
    const messageId = messageKeyOf(flagOf(target.subject, new Set()), target.name);
    if (messageId === undefined) return;
    reported.add(key);
    context.report({ node: asNode(target.at), messageId, data: { name: target.name } });
  }

  return {
    Program(program: Node): void {
      imports.read(program);
      state.names = betterEffectNames(program);
      state.namespaces = betterEffectNamespaces(program);
      reported = new Set();
    },
    CallExpression(node: Node): void {
      const call = asRecord(node);
      if (!imports.isImported(call['callee'], 'airlock')) return;
      for (const callee of returnedClassCallees(context, call)) {
        const target = targetOf(context, callee);
        if (target !== undefined) reportTarget(target);
      }
    },
  };
}

export const transientFlagRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description:
          'Report an airlock classify class that does not declare transient, and a deadlock or serialization class that declares transient = true.',
      },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [],
    createOnce: createTransientFlag,
  }),
);
