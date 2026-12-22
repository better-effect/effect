import { settleSync } from '@better-effect/kernel';
import type { Context, Fixer, Node } from '@oxlint/plugins';
import type { Node as TsNode, Symbol as TsSymbol, Type } from 'typescript';
import { isModuleDeclaration, isStringLiteral } from 'typescript';
import { asNode, asRecord, identifierName, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { importedCallMatcher } from '../kit/better-effect-imports.ts';
import type { ImportedCallMatcher } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { scopeAt, visibleVariable } from '../kit/node-guards.ts';
import { ERASED_WRAPPERS } from '../kit/platform-globals.ts';
import { packageNameOf } from '../airlocks/package-name.ts';
import { getTypedServices } from '../kit/typed.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { messagesOf } from '../catalogue.ts';

const PEELED: ReadonlySet<string> = new Set([
  'ChainExpression',
  'ParenthesizedExpression',
  ...ERASED_WRAPPERS,
]);

const WIRE_MODULE = '@better-effect/wire';

type Edit = ReturnType<Fixer['removeRange']>;

type WireDepsMessage = 'wireDepsRun' | 'wireDepsUse' | 'wireDepsRead';

function peel(value: unknown): NodeRecord | undefined {
  let current = isRecord(value) ? value : undefined;
  while (current !== undefined && PEELED.has(String(current['type']))) {
    const inner = current['expression'];
    if (!isRecord(inner)) return undefined;
    current = inner;
  }
  return current;
}

function propertyName(member: NodeRecord): string | undefined {
  return member['computed'] === true ? undefined : identifierName(member['property']);
}

function outermost(member: NodeRecord): NodeRecord {
  let current = member;
  let parent = parentOf(current);
  while (parent !== undefined && PEELED.has(String(parent['type']))) {
    current = parent;
    parent = parentOf(current);
  }
  return current;
}

function calleeName(call: NodeRecord): string | undefined {
  const callee = peel(call['callee']);
  if (callee === undefined) return undefined;
  if (callee['type'] === 'MemberExpression') return propertyName(callee);
  return identifierName(callee);
}

function messageOf(member: NodeRecord): WireDepsMessage {
  const target = outermost(member);
  const parent = parentOf(target);
  if (parent?.['type'] !== 'CallExpression') return 'wireDepsRead';
  const args = parent['arguments'];
  if (!Array.isArray(args) || !args.includes(target)) return 'wireDepsRead';
  const name = calleeName(parent);
  if (name === 'run') return 'wireDepsRun';
  return name === 'use' ? 'wireDepsUse' : 'wireDepsRead';
}

function isWrite(member: NodeRecord): boolean {
  const target = outermost(member);
  const parent = parentOf(target);
  if (parent === undefined) return false;
  if (parent['type'] === 'AssignmentExpression') return parent['left'] === target;
  if (parent['type'] === 'UpdateExpression') return parent['argument'] === target;
  return (
    parent['type'] === 'UnaryExpression' &&
    parent['operator'] === 'delete' &&
    parent['argument'] === target
  );
}

function constInitIsWire(definition: unknown, matches: ImportedCallMatcher): boolean {
  if (!isRecord(definition) || definition['type'] !== 'Variable') return false;
  const declarator = definition['node'];
  if (!isRecord(declarator) || parentOf(declarator)?.['kind'] !== 'const') return false;
  const init = peel(declarator['init']);
  return init !== undefined && matches(init, 'wire');
}

function wiredConst(context: Context, matches: ImportedCallMatcher, name: NodeRecord): boolean {
  const called = identifierName(name);
  if (called === undefined) return false;
  const variable = visibleVariable(scopeAt(context.sourceCode, name), called);
  return variable?.defs.some((definition) => constInitIsWire(definition, matches)) ?? false;
}

function partsOf(type: Type): readonly Type[] {
  return type.isUnion() || type.isIntersection() ? type.types : [type];
}

function isTsNode(value: unknown): value is TsNode {
  return typeof value === 'object' && value !== null && 'kind' in value;
}

function insideWireModule(node: TsNode): boolean {
  const parent: unknown = node.parent;
  if (!isTsNode(parent)) return false;
  if (
    isModuleDeclaration(parent) &&
    isStringLiteral(parent.name) &&
    parent.name.text === WIRE_MODULE
  ) {
    return true;
  }
  return insideWireModule(parent);
}

function isWireFile(fileName: string): boolean {
  const found = packageNameOf(fileName);
  return found.kind === 'ok' && found.value === WIRE_MODULE;
}

function symbolIsWire(symbol: TsSymbol | undefined): boolean {
  if (symbol?.getName() !== 'Wiring') return false;
  const declarations = symbol.getDeclarations();
  if (declarations === undefined) return false;
  return declarations.some(
    (declaration) =>
      insideWireModule(declaration) || isWireFile(declaration.getSourceFile().fileName),
  );
}

function hasWiringType(context: Context, receiver: NodeRecord): boolean {
  const services = getTypedServices(context);
  if (services === undefined) return false;
  const read = settleSync(() => {
    const at = services.toTsNode(asNode(receiver));
    return services.checker.getNonNullableType(services.checker.getTypeAtLocation(at));
  });
  if (read.kind !== 'ok') return false;
  return partsOf(read.value).some((part) => symbolIsWire(part.getSymbol() ?? part.aliasSymbol));
}

function isWiring(context: Context, matches: ImportedCallMatcher, receiver: NodeRecord): boolean {
  if (matches(receiver, 'wire')) return true;
  if (wiredConst(context, matches, receiver)) return true;
  return hasWiringType(context, receiver);
}

function depsSpan(text: string, member: NodeRecord): [number, number] | undefined {
  const property = member['property'];
  if (!isRecord(property)) return undefined;
  const [propertyStart, propertyEnd] = rangeOf(property);
  let cursor = propertyStart;
  while (cursor > 0 && text[cursor - 1] === ' ') cursor -= 1;
  if (text[cursor - 1] !== '.') return undefined;
  cursor -= 1;
  if (text[cursor - 1] === '?') cursor -= 1;
  return [cursor, propertyEnd];
}

function createNoWireDepsRule(): YagniRule {
  return defineYagniRule({
    name: 'no-wire-deps',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Report a read of .deps on a wire() result and remove it.',
      },
      messages: messagesOf('no-wire-deps'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let matches: ImportedCallMatcher = () => false;
      return {
        Program(program: Node): void {
          matches = importedCallMatcher(context, program);
        },
        MemberExpression(node: Node): void {
          const member = asRecord(node);
          if (propertyName(member) !== 'deps' || isWrite(member)) return;
          const receiver = peel(member['object']);
          if (receiver === undefined || !isWiring(context, matches, receiver)) return;
          const span = depsSpan(context.sourceCode.text, member);
          const fix =
            span === undefined ? undefined : (fixer: Fixer): Edit => fixer.removeRange(span);
          context.report({
            node,
            messageId: messageOf(member),
            ...(fix === undefined ? {} : { fix }),
          });
        },
      };
    },
  });
}

export const noWireDepsRule: YagniRule = Object.freeze(
  withEslintCreate('no-wire-deps', createNoWireDepsRule()),
);
