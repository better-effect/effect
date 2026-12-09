import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { listOf } from '../kit/node-guards.ts';
import { createCoreImports } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedLocalNames } from '../kit/imports.ts';
import { memberName } from '../kit/scan.ts';
import { messagesOf } from '../catalogue.ts';

const WRAPPERS: ReadonlySet<string> = new Set(['TSAsExpression', 'TSSatisfiesExpression']);

const DEADLOCK_NAME = Object.freeze(/deadlock|serializ/i);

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

function ownFlag(cls: NodeRecord): boolean | undefined {
  const body = cls['body'];
  const members = isRecord(body) && Array.isArray(body['body']) ? body['body'] : [];
  for (const member of listOf(members)) {
    if (!isRecord(member) || member['type'] !== 'PropertyDefinition') continue;
    if (keyNameOf(member) === 'transient') return isLiteral(member['value'], true);
  }
  return undefined;
}

function nameOfEntry(element: NodeRecord): string | undefined {
  if (element['type'] === 'Identifier' && typeof element['name'] === 'string') {
    return element['name'];
  }
  return memberName(element);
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

export const noUnsafeTransientRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unsafe-transient',
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description:
          'Require every airlock `transient` entry to be a class carrying the `transient` flag, and deadlock errors only on transaction-level airlocks.',
      },
      messages: messagesOf('no-unsafe-transient'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const core = createCoreImports(context);
      let classes: ReadonlyMap<string, NodeRecord> = new Map();
      let imported: ReadonlySet<string> = new Set();

      const mayCarryFlag = (cls: NodeRecord, seen: ReadonlySet<NodeRecord>): boolean => {
        const own = ownFlag(cls);
        if (own !== undefined) return own;
        const base = cls['superClass'];
        if (!isRecord(base)) return false;
        const baseName = base['type'] === 'Identifier' ? String(base['name']) : undefined;
        const target = baseName === undefined ? undefined : classes.get(baseName);

        if (target === undefined) return baseName === undefined || imported.has(baseName);
        if (seen.has(target)) return true;
        return mayCarryFlag(target, new Set([...seen, cls]));
      };

      const isStatementLevel = (airlockCall: NodeRecord): boolean => {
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
      };

      const checkEntry = (element: NodeRecord, statementLevel: boolean): void => {
        const name = nameOfEntry(element);
        if (name === undefined) return;
        const cls = element['type'] === 'Identifier' ? classes.get(name) : undefined;
        const unflagged = cls !== undefined && !mayCarryFlag(cls, new Set());
        const deadlock = statementLevel && DEADLOCK_NAME.test(name);
        if (unflagged || deadlock) {
          context.report({ node: asNode(element), messageId: 'transientUnjustified' });
        }
      };

      const checkProperty = (property: NodeRecord, statementLevel: boolean): void => {
        const value = property['value'];
        if (!isRecord(value)) return;
        const list = unwrap(value);
        if (list['type'] !== 'ArrayExpression' || !Array.isArray(list['elements'])) {
          context.report({ node: asNode(value), messageId: 'transientNotLiteral' });
          return;
        }
        for (const element of listOf(list['elements'])) {
          if (!isRecord(element)) continue;
          if (element['type'] === 'SpreadElement') {
            context.report({ node: asNode(element), messageId: 'transientNotLiteral' });
          } else {
            checkEntry(element, statementLevel);
          }
        }
      };

      return {
        Program(program: Node): void {
          core.read(program);
          const found = new Map<string, NodeRecord>();
          const locals = new Set<string>();
          const body = asRecord(program)['body'];
          for (const statement of listOf(body)) {
            for (const local of importedLocalNames(statement)) locals.add(local);
            const entry = isRecord(statement) ? classOf(statement) : undefined;
            if (entry !== undefined) found.set(entry[0], entry[1]);
          }
          classes = found;
          imported = locals;
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          if (core.memberOf(call['callee']) !== 'airlock') return;
          const args = call['arguments'];
          const first: unknown = Array.isArray(args) ? args[0] : undefined;
          if (!isRecord(first) || first['type'] !== 'ObjectExpression') return;
          const properties = nodesOf(first['properties']);
          if (properties.some((p) => isNamedProperty(p, 'retry') && isLiteral(p['value'], false))) {
            return;
          }
          const statementLevel = isStatementLevel(call);
          for (const property of properties) {
            if (isNamedProperty(property, 'transient')) checkProperty(property, statementLevel);
          }
        },
      };
    },
  }),
);
