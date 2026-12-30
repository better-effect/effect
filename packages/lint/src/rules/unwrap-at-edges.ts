import { eslintCompatPlugin } from '@oxlint/plugins';
import type { Node, SourceCode } from '@oxlint/plugins';
import { AIRLOCK_DIRS_DESCRIPTION, borderReport, isInBorder } from '../kit/airlock-border.ts';
import { causeOf, panic } from '@better-effect/kernel';
import { findBorder } from '../airlocks/border-search.ts';
import type { Border } from '../kit/airlock-border.ts';
import { asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreCalleeOf } from '../kit/core-callee.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import {
  coreExportOf,
  coreNames,
  isAirlockCallback,
  isAirlockSyncCallback,
  isFunctionNode,
  isOpBody,
  opBodyAt,
  opContextAt,
} from '../kit/core-ops.ts';
import type { CoreNames, OpContextAccess } from '../kit/core-ops.ts';
import { DEFAULT_EDGE_DIRS, isEdgeFile, isUnderRootDir } from '../kit/edges.ts';
import { exportCallees } from '../kit/export-calls.ts';
import { scopeOf } from '../kit/imports.ts';
import { isTestFile } from '../kit/test-file.ts';
import { messagesOf } from '../catalogue.ts';
import { visibleVariable } from '../kit/node-guards.ts';
import { DEFAULT_AIRLOCK_DIRS } from './airlock-at-edges.ts';

export interface UnwrapAtEdgesOptions {
  readonly edgeDirs: readonly string[];
  readonly anywhere: boolean;
  readonly airlockDirs: readonly string[];
  readonly allowDirs: readonly string[];
  readonly unwrapModules: readonly string[];
}

export const DEFAULT_UNWRAP_ANYWHERE = false;

export const DEFAULT_UNWRAP_ALLOW_DIRS: readonly string[] = Object.freeze([]);

export const DEFAULT_UNWRAP_MODULES: readonly string[] = Object.freeze([]);

export const DEFAULT_UNWRAP_AT_EDGES_OPTIONS: UnwrapAtEdgesOptions = Object.freeze({
  edgeDirs: DEFAULT_EDGE_DIRS,
  anywhere: DEFAULT_UNWRAP_ANYWHERE,
  airlockDirs: DEFAULT_AIRLOCK_DIRS,
  allowDirs: DEFAULT_UNWRAP_ALLOW_DIRS,
  unwrapModules: DEFAULT_UNWRAP_MODULES,
});

const STRING_ITEMS = Object.freeze({
  type: 'array',
  items: Object.freeze({ type: 'string', minLength: 1 }),
} as const);

const HOLDING_SLOTS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  MemberExpression: Object.freeze(['object']),
  CallExpression: Object.freeze(['callee']),
  NewExpression: Object.freeze(['callee']),
  TaggedTemplateExpression: Object.freeze(['tag']),
  TSNonNullExpression: Object.freeze(['expression']),
  ClassDeclaration: Object.freeze(['superClass']),
  ClassExpression: Object.freeze(['superClass']),
  TSInstantiationExpression: Object.freeze(['expression']),
  Decorator: Object.freeze(['expression']),
});

function sameNode(left: unknown, right: unknown): boolean {
  if (!isRecord(left) || !isRecord(right) || left['type'] !== right['type']) return false;
  return rangeOf(left).join('-') === rangeOf(right).join('-');
}

interface DefinitionView {
  readonly type: unknown;
  readonly node: unknown;
}

function definitionOf(raw: unknown): DefinitionView | undefined {
  return isRecord(raw) ? { type: raw['type'], node: raw['node'] } : undefined;
}

function argumentsOf(call: NodeRecord): readonly unknown[] {
  const args = call['arguments'];
  return Array.isArray(args) ? args : [];
}

function hasTypeArguments(call: NodeRecord): boolean {
  return call['typeArguments'] != null || call['typeParameters'] != null;
}

function isEmptyObject(node: unknown): boolean {
  if (!isRecord(node) || node['type'] !== 'ObjectExpression') return false;
  const properties = node['properties'];
  return Array.isArray(properties) && properties.length === 0;
}

function dropsNothing(call: NodeRecord, inner: NodeRecord): boolean {
  const [, second, ...rest] = argumentsOf(inner);
  const innerKept = rest.length === 0 && (second === undefined || isEmptyObject(second));
  return (
    argumentsOf(call).length === 1 &&
    innerKept &&
    !hasTypeArguments(call) &&
    !hasTypeArguments(inner)
  );
}

function holdsCall(parent: NodeRecord, call: NodeRecord): boolean {
  const type = String(parent['type']);
  if (type === 'BinaryExpression') {
    return parent['operator'] === '**' && sameNode(parent['left'], call);
  }
  return (HOLDING_SLOTS[type] ?? []).some((slot) => sameNode(parent[slot], call));
}

function bindsAsBefore(call: NodeRecord, target: NodeRecord): boolean {
  if (target['type'] === 'SequenceExpression') return false;
  const parent = call['parent'];
  return !isRecord(parent) || !holdsCall(parent, call);
}

function readsMemberOnly(identifier: unknown): boolean {
  if (!isRecord(identifier)) return false;
  const member = identifier['parent'];
  if (!isRecord(member) || member['type'] !== 'MemberExpression') return false;
  if (member['computed'] === true || !sameNode(member['object'], identifier)) return false;
  const property = member['property'];
  if (!isRecord(property) || property['name'] !== 'use') return true;
  const parent = member['parent'];
  return (
    isRecord(parent) && parent['type'] === 'CallExpression' && sameNode(parent['callee'], member)
  );
}

type UnwrapPlace = 'op' | 'airlock' | 'airlockSync';

function placeOfFunction(
  sourceCode: SourceCode,
  fn: NodeRecord,
  names: CoreNames,
): UnwrapPlace | undefined {
  if (isOpBody(fn, names)) return 'op';
  if (isAirlockCallback(sourceCode, fn, names)) return 'airlock';
  return isAirlockSyncCallback(sourceCode, fn, names) ? 'airlockSync' : undefined;
}

function unwrapPlaceAt(
  sourceCode: SourceCode,
  call: NodeRecord,
  names: CoreNames,
): UnwrapPlace | undefined {
  let current = call['parent'];
  while (isRecord(current)) {
    const place = isFunctionNode(current) ? placeOfFunction(sourceCode, current, names) : undefined;
    if (place !== undefined) return place;
    current = current['parent'];
  }
  return undefined;
}

function unwrapAtEdges(): YagniRule {
  const rule = defineYagniRule({
    name: 'unwrap-at-edges',
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: {
            edgeDirs: { type: 'array', items: { type: 'string', minLength: 1 } },
            anywhere: { type: 'boolean' },
            airlockDirs: {
              ...STRING_ITEMS,
              description: AIRLOCK_DIRS_DESCRIPTION,
            },
            allowDirs: STRING_ITEMS,
            unwrapModules: STRING_ITEMS,
          },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report unwrap inside an op body instead of at an edge.' },
      messages: messagesOf('unwrap-at-edges'),
    },
    defaultOptions: [DEFAULT_UNWRAP_AT_EDGES_OPTIONS],
    createOnce: (context) => {
      let options = DEFAULT_UNWRAP_AT_EDGES_OPTIONS;
      let names: CoreNames = new Map();
      let exempt = false;
      let isUnwrap: (callee: unknown) => boolean = () => false;
      let border: Border | undefined;
      const borderOfFile = (): Border => {
        const found = findBorder(context.filename, context.cwd, options.airlockDirs);
        return found.kind === 'ok' ? found.value : panic(causeOf(found));
      };

      const awaitedRun = (call: NodeRecord): NodeRecord | undefined => {
        const arg = argumentsOf(call)[0];
        if (!isRecord(arg) || arg['type'] !== 'AwaitExpression') return undefined;
        const inner = arg['argument'];
        if (!isRecord(inner) || inner['type'] !== 'CallExpression') return undefined;
        return coreExportOf(inner['callee'], names) === 'run' ? inner : undefined;
      };

      const targetOf = (inner: NodeRecord | undefined): NodeRecord | undefined => {
        const target = inner === undefined ? undefined : argumentsOf(inner)[0];
        return isRecord(target) && target['type'] !== 'SpreadElement' ? target : undefined;
      };

      const namesStayBound = (
        call: NodeRecord,
        inner: NodeRecord,
        access: OpContextAccess,
      ): boolean => {
        if (coreCalleeOf(context.sourceCode)(inner['callee']) !== 'run') return false;
        const variable = visibleVariable(scopeOf(context, call), access.name);
        const body = opBodyAt(call, names);
        const definition = definitionOf(variable?.defs[0]);
        if (variable === undefined || body === undefined || definition?.type !== 'Parameter') {
          return false;
        }
        if (!sameNode(definition.node, body)) return false;
        if (variable.references.some((reference) => reference.isWrite())) return false;
        return (
          access.kind === 'destructured' ||
          variable.references.every((reference) => readsMemberOnly(reference.identifier))
        );
      };

      const rewriteIsSafe = (
        call: NodeRecord,
        inner: NodeRecord,
        target: NodeRecord,
        access: OpContextAccess,
      ): boolean =>
        namesStayBound(call, inner, access) &&
        (!options.anywhere || dropsNothing(call, inner)) &&
        bindsAsBefore(call, target);

      const report = (node: Node, call: NodeRecord, place: UnwrapPlace): void => {
        if (place !== 'op') {
          context.report({ node, messageId: 'unwrapInAirlock', data: { door: place } });
          return;
        }
        const inner = awaitedRun(call);
        const target = targetOf(inner);
        const access = opContextAt(call, names);
        const offer =
          inner !== undefined &&
          target !== undefined &&
          access !== undefined &&
          rewriteIsSafe(call, inner, target, access);
        if (!offer) {
          context.report({ node, messageId: 'unwrapInOp' });
          return;
        }
        const [start, end] = rangeOf(target);
        const sub = context.sourceCode.text.slice(start, end);
        const [callStart, callEnd] = rangeOf(call);
        context.report({
          node,
          messageId: 'unwrapInOp',
          suggest: [
            {
              messageId: 'useUse',
              fix: (fixer) =>
                fixer.replaceTextRange([callStart, callEnd], `await ${access.text}(${sub})`),
            },
          ],
        });
      };

      return {
        before(): void {
          [options] = readOptions<readonly [UnwrapAtEdgesOptions]>(context, [
            DEFAULT_UNWRAP_AT_EDGES_OPTIONS,
          ]);
          const { filename, cwd } = context;
          exempt = options.anywhere
            ? isUnderRootDir(filename, cwd, options.allowDirs)
            : isTestFile(filename) || isEdgeFile(filename, cwd, options.edgeDirs);
          border = undefined;
        },
        Program(program: Node): void {
          names = coreNames(program);
          isUnwrap = options.anywhere
            ? exportCallees(context, program, { name: 'unwrap', modules: options.unwrapModules })
            : (callee) =>
                coreExportOf(callee, names) === 'unwrap' &&
                coreCalleeOf(context.sourceCode)(callee) === 'unwrap';
        },
        CallExpression(node: Node): void {
          if (exempt) return;
          const call = asRecord(node);
          if (!isUnwrap(call['callee'])) return;
          if (options.anywhere) {
            border ??= borderOfFile();
            if (isInBorder(context.filename, context.cwd, border)) return;
          }
          const place =
            border?.unreadable === undefined
              ? unwrapPlaceAt(context.sourceCode, call, names)
              : undefined;
          if (place !== undefined) {
            report(node, call, place);
            return;
          }
          if (border === undefined) return;
          context.report({ node, ...borderReport(border, 'unwrapOutsideEdge') });
        },
      };
    },
  });
  eslintCompatPlugin({ meta: { name: 'unwrap-at-edges' }, rules: { 'unwrap-at-edges': rule } });
  return rule;
}

export const unwrapAtEdgesRule: YagniRule = Object.freeze(unwrapAtEdges());
