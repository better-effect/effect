import type { Context, Node } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  childNodes,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  betterEffectNames,
  betterEffectNamespaces,
  visibleBeCallee,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { createCoreImports, isFunctionNode } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { failureBaseOf } from '../kit/const-base.ts';
import type { BetterEffectImports } from '../kit/const-base.ts';
import { isDeadlockName, isTagRead } from '../kit/failure-tag.ts';
import { listOf } from '../kit/node-guards.ts';
import { hasOpaqueKey, hasSpread, objectProperty, optionsArgument } from '../kit/options.ts';
import { memberName } from '../kit/scan.ts';
import { messagesOf } from '../catalogue.ts';

type ClassMap = ReadonlyMap<string, NodeRecord>;

interface ClassIndex {
  readonly classes: ClassMap;
  readonly tags: ReadonlyMap<string, readonly string[]>;
}

interface Entry {
  readonly node: NodeRecord;
  readonly name: string;
  readonly roots: readonly string[];
}

const WRAPPERS: ReadonlySet<string> = new Set(['TSAsExpression', 'TSSatisfiesExpression']);

function unwrap(node: NodeRecord): NodeRecord {
  let current = node;
  while (WRAPPERS.has(String(current['type'])) && isRecord(current['expression'])) {
    current = current['expression'];
  }
  return current;
}

function keyNameOf(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['computed'] === true || !isRecord(key)) return undefined;
  if (typeof key['name'] === 'string') return key['name'];
  return typeof key['value'] === 'string' ? key['value'] : undefined;
}

function isNamedProperty(property: NodeRecord, name: string): boolean {
  return property['type'] === 'Property' && keyNameOf(property) === name;
}

function isLiteral(node: unknown, value: boolean): boolean {
  if (!isRecord(node)) return false;
  const inner = unwrap(node);
  return inner['type'] === 'Literal' && inner['value'] === value;
}

function declaredClass(declaration: NodeRecord): readonly [string, NodeRecord] | undefined {
  const id = declaration['id'];
  return isRecord(id) && typeof id['name'] === 'string' ? [id['name'], declaration] : undefined;
}

function declaratorClass(declarator: unknown): readonly [string, NodeRecord] | undefined {
  if (!isRecord(declarator)) return undefined;
  const id = declarator['id'];
  const init = declarator['init'];
  return isRecord(id) &&
    typeof id['name'] === 'string' &&
    isRecord(init) &&
    init['type'] === 'ClassExpression'
    ? [id['name'], init]
    : undefined;
}

function classOf(statement: NodeRecord): readonly [string, NodeRecord] | undefined {
  const declaration = isRecord(statement['declaration']) ? statement['declaration'] : statement;
  if (declaration['type'] === 'ClassDeclaration') return declaredClass(declaration);
  if (declaration['type'] !== 'VariableDeclaration') return undefined;
  for (const declarator of listOf(declaration['declarations'])) {
    const found = declaratorClass(declarator);
    if (found !== undefined) return found;
  }
  return undefined;
}

function emitsField(member: NodeRecord): boolean {
  return (
    member['type'] === 'PropertyDefinition' &&
    member['static'] !== true &&
    member['declare'] !== true &&
    member['abstract'] !== true
  );
}

function ownFlag(cls: NodeRecord): boolean | undefined {
  const body = cls['body'];
  const members = isRecord(body) ? nodesOf(body['body']) : [];
  const flag = members.find((member) => emitsField(member) && keyNameOf(member) === 'transient');
  return flag === undefined ? undefined : isLiteral(flag['value'], true);
}

function baseOf(cls: NodeRecord, classes: ClassMap): NodeRecord | undefined {
  const base = cls['superClass'];
  const named = isRecord(base) && base['type'] === 'Identifier' ? String(base['name']) : undefined;
  return named === undefined ? undefined : classes.get(named);
}

function flagOf(
  cls: NodeRecord,
  classes: ClassMap,
  seen: ReadonlySet<NodeRecord> = new Set(),
): boolean | undefined {
  const own = ownFlag(cls);
  if (own !== undefined) return own;
  const base = baseOf(cls, classes);
  if (base === undefined || seen.has(base)) return undefined;
  return flagOf(base, classes, new Set([...seen, cls]));
}

function descendsFrom(
  cls: NodeRecord,
  roots: ReadonlySet<NodeRecord>,
  classes: ClassMap,
  seen: ReadonlySet<NodeRecord> = new Set(),
): boolean {
  if (roots.has(cls)) return true;
  const base = baseOf(cls, classes);
  if (base === undefined || seen.has(cls)) return false;
  return descendsFrom(base, roots, classes, new Set([...seen, cls]));
}

function unsafeUnder(roots: readonly string[], classes: ClassMap): string | undefined {
  const rootNodes = new Set(roots.map((name) => classes.get(name)).filter(isRecord));
  for (const [name, cls] of classes) {
    if (flagOf(cls, classes) === false && descendsFrom(cls, rootNodes, classes)) return name;
  }
  return undefined;
}

function resultOf(fn: NodeRecord): NodeRecord | undefined {
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  if (body['type'] !== 'BlockStatement') return body;
  const statements = nodesOf(body['body']);
  const only = statements.length === 1 ? statements[0] : undefined;
  const result = only?.['type'] === 'ReturnStatement' ? only['argument'] : undefined;
  return isRecord(result) ? result : undefined;
}

function termsOf(expression: NodeRecord): readonly NodeRecord[] {
  const inner = unwrap(expression);
  if (inner['type'] !== 'LogicalExpression' || inner['operator'] !== '||') return [inner];
  return nodesOf([inner['left'], inner['right']]).flatMap(termsOf);
}

function acceptsAll(choice: NodeRecord): boolean {
  if (!isFunctionNode(choice)) return false;
  const result = resultOf(choice);
  return result !== undefined && termsOf(result).some((term) => isLiteral(term, true));
}

function tagSide(comparison: NodeRecord): NodeRecord | undefined {
  if (comparison['operator'] !== '===' && comparison['operator'] !== '==') return undefined;
  const left = comparison['left'];
  const right = comparison['right'];
  if (!isRecord(left) || !isRecord(right)) return undefined;
  if (isTagRead(left)) return right;
  return isTagRead(right) ? left : undefined;
}

function tagEntry(node: NodeRecord, index: ClassIndex): readonly Entry[] {
  const text = stringTextOf(node);
  return text === undefined ? [] : [{ node, name: text, roots: index.tags.get(text) ?? [] }];
}

function classEntry(node: unknown, index: ClassIndex): readonly Entry[] {
  if (!isRecord(node)) return [];
  if (node['type'] === 'Identifier') {
    const name = String(node['name']);
    return [{ node, name, roots: index.classes.has(name) ? [name] : [] }];
  }
  const name = memberName(node);
  return name === undefined ? [] : [{ node, name, roots: [] }];
}

function termEntry(term: NodeRecord, index: ClassIndex): readonly Entry[] {
  if (term['type'] !== 'BinaryExpression') return [];
  if (term['operator'] === 'instanceof') return classEntry(term['right'], index);
  const literal = tagSide(term);
  return literal === undefined ? [] : tagEntry(literal, index);
}

function entriesOf(choice: NodeRecord, index: ClassIndex): readonly Entry[] {
  if (isFunctionNode(choice)) {
    const result = resultOf(choice);
    const terms = result === undefined ? [] : termsOf(result);
    return terms.flatMap((term) => termEntry(term, index));
  }
  if (choice['type'] === 'ArrayExpression') {
    return nodesOf(choice['elements']).flatMap((element) => tagEntry(element, index));
  }
  return tagEntry(choice, index);
}

function containsTransactionCall(root: NodeRecord): boolean {
  if (root['type'] === 'CallExpression') {
    const callee = root['callee'];
    if (
      isRecord(callee) &&
      (callee['name'] === 'transaction' || memberName(callee) === 'transaction')
    ) {
      return true;
    }
  }
  return childNodes(root).some(containsTransactionCall);
}

function isStatementLevel(airlockCall: NodeRecord): boolean {
  const parent = parentOf(airlockCall);
  if (parent?.['type'] !== 'CallExpression') return false;
  const callee = parent['callee'];
  if (!isRecord(callee)) return false;
  const [start, end] = rangeOf(callee);
  const [from, to] = rangeOf(airlockCall);
  if (start !== from || end !== to) return false;
  const args = parent['arguments'];
  const wrapped: unknown = Array.isArray(args) ? args[0] : undefined;
  return isRecord(wrapped) && !containsTransactionCall(wrapped);
}

function retryChoiceOf(call: NodeRecord): NodeRecord | undefined {
  const options = optionsArgument(call, 1);
  if (typeof options === 'string' || hasSpread(options) || hasOpaqueKey(options)) return undefined;
  const value = objectProperty(options, 'retryOnError')?.['value'];
  return isRecord(value) ? unwrap(value) : undefined;
}

function retriesStatement(call: NodeRecord, core: ReturnType<typeof createCoreImports>): boolean {
  const [target] = nodesOf(call['arguments']);
  if (target === undefined) return false;
  const wrapped = unwrap(target);
  if (wrapped['type'] !== 'CallExpression') return false;
  const airlockCall = wrapped['callee'];
  if (!isRecord(airlockCall) || airlockCall['type'] !== 'CallExpression') return false;
  return core.memberOf(airlockCall['callee']) === 'airlock' && isStatementLevel(airlockCall);
}

function indexOf(context: Context, program: Node, imports: BetterEffectImports): ClassIndex {
  const classes = new Map<string, NodeRecord>();
  const tags = new Map<string, string[]>();
  for (const statement of nodesOf(asRecord(program)['body'])) {
    const entry = classOf(statement);
    if (entry === undefined) continue;
    classes.set(entry[0], entry[1]);
    const base = failureBaseOf(context, entry[1], imports);
    const tag = base === undefined ? undefined : stringTextOf(nodesOf(base.call['arguments'])[0]);
    if (tag !== undefined) tags.set(tag, [...(tags.get(tag) ?? []), entry[0]]);
  }
  return { classes, tags };
}

export const noUnsafeTransientRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unsafe-transient',
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description:
          'Disallow a `retryOnError` of an airlock or of a schedule `retry()` that can retry a failure whose class declares `transient = false`, or a deadlock on an airlock that wraps one statement.',
      },
      messages: messagesOf('no-unsafe-transient'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const core = createCoreImports(context);
      let index: ClassIndex = { classes: new Map(), tags: new Map() };
      let names: ReadonlyMap<string, BeName> = new Map();
      let namespaces: ReadonlyMap<string, string> = new Map();

      const reportUnsafe = (node: NodeRecord, roots: readonly string[]): void => {
        const unsafe = unsafeUnder(roots, index.classes);
        if (unsafe === undefined) return;
        context.report({
          node: asNode(node),
          messageId: 'retryNotTransient',
          data: { name: unsafe },
        });
      };

      const reportEntry = (entry: Entry, statementLevel: boolean): void => {
        if (isDeadlockName(entry.name)) {
          if (!statementLevel) return;
          context.report({
            node: asNode(entry.node),
            messageId: 'retryDeadlock',
            data: { name: entry.name },
          });
          return;
        }
        reportUnsafe(entry.node, entry.roots);
      };

      const reportEntries = (choice: NodeRecord, statementLevel: boolean): void => {
        for (const entry of entriesOf(choice, index)) reportEntry(entry, statementLevel);
      };

      const checkChoice = (choice: NodeRecord, airlockCall: NodeRecord): void => {
        if (acceptsAll(choice)) {
          context.report({ node: asNode(choice), messageId: 'retryAll' });
          return;
        }
        reportEntries(choice, isStatementLevel(airlockCall));
      };

      const checkAirlock = (call: NodeRecord): void => {
        const [first] = nodesOf(call['arguments']);
        if (first?.['type'] !== 'ObjectExpression') return;
        const property = nodesOf(first['properties']).find((entry) =>
          isNamedProperty(entry, 'retryOnError'),
        );
        const value = property?.['value'];
        if (isRecord(value)) checkChoice(unwrap(value), call);
      };

      const checkRetry = (call: NodeRecord): void => {
        const callee = visibleBeCallee(context, call['callee'], names, namespaces);
        if (callee?.pkg !== 'schedule' || callee.name !== 'retry') return;
        const choice = retryChoiceOf(call);
        if (choice === undefined) return;
        if (acceptsAll(choice)) {
          reportUnsafe(
            choice,
            [...index.classes.keys()].filter((name) => !isDeadlockName(name)),
          );
          return;
        }
        reportEntries(choice, retriesStatement(call, core));
      };

      const checkAirlockOrRetry = (call: NodeRecord): void => {
        if (core.memberOf(call['callee']) === 'airlock') checkAirlock(call);
        else checkRetry(call);
      };

      return {
        Program(program: Node): void {
          core.read(program);
          names = betterEffectNames(program);
          namespaces = betterEffectNamespaces(program);
          index = indexOf(context, program, { names, namespaces });
        },
        CallExpression(node: Node): void {
          checkAirlockOrRetry(asRecord(node));
        },
      };
    },
  }),
);
