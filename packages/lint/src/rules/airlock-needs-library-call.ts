import type { Context, Node } from '@oxlint/plugins';
import { causeOf, panic } from '@better-effect/kernel';
import { findBorder } from '../airlocks/border-search.ts';
import { messagesOf } from '../catalogue.ts';
import { AIRLOCK_DIRS_DESCRIPTION, isInBorder } from '../kit/airlock-border.ts';
import { asNode, asRecord, literalOf, nodesOf, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { exportCallees } from '../kit/export-calls.ts';
import type { ExportOrigin } from '../kit/export-calls.ts';
import { keyName } from '../kit/failure-provenance.ts';
import { importDeclarations } from '../kit/imports.ts';
import { localBindingOf, unwrapped } from '../kit/local-binding.ts';
import { ERASED_WRAPPERS, globalRoots } from '../kit/platform-globals.ts';
import type { GlobalRoot } from '../kit/platform-globals.ts';

const RULE_NAME = 'airlock-needs-library-call';

export const THROWING_PLATFORM_CALLS: readonly string[] = Object.freeze([
  'JSON.parse',
  'new RegExp',
  'new URL',
  'structuredClone',
  'atob',
  'decodeURI',
  'decodeURIComponent',
  'fetch',
  'crypto.*',
]);

const GLOBAL_NAMES: ReadonlySet<string> = new Set(
  THROWING_PLATFORM_CALLS.map((call) => call.replace('new ', '').split('.')[0] ?? call),
);

const OUT_DOOR: ExportOrigin = Object.freeze({ name: 'unwrap', modules: Object.freeze([]) });

const OWN_SPECIFIER = Object.freeze(/^(?:\.{1,2}(?:\/|$)|[#~]|@\/|@better-effect\/)/);

const CALLEE_WRAPPERS: ReadonlySet<string> = new Set([
  ...ERASED_WRAPPERS,
  'ChainExpression',
  'ParenthesizedExpression',
  'TSInstantiationExpression',
]);

const AIRLOCK_DIRS_SCHEMA = Object.freeze({
  type: 'array',
  items: Object.freeze({ type: 'string', minLength: 1 }),
  description: AIRLOCK_DIRS_DESCRIPTION,
} as const);

interface Options {
  readonly airlockDirs: readonly string[];
}

const DEFAULT_OPTIONS: Options = Object.freeze({ airlockDirs: Object.freeze([]) });

function isForeign(source: unknown): boolean {
  const specifier = literalOf(unwrapped(source));
  return specifier !== undefined && !OWN_SPECIFIER.test(specifier);
}

function importsValue(statement: NodeRecord): boolean {
  if (statement['importKind'] === 'type') return false;
  const specifiers = nodesOf(statement['specifiers']);
  return (
    specifiers.length === 0 || specifiers.some((specifier) => specifier['importKind'] !== 'type')
  );
}

function outermostOf(node: NodeRecord): NodeRecord {
  let current = node;
  let parent = parentOf(current);
  while (parent !== undefined && CALLEE_WRAPPERS.has(String(parent['type']))) {
    current = parent;
    parent = parentOf(current);
  }
  return current;
}

function callTypeOf(callee: NodeRecord): string | undefined {
  const parent = parentOf(callee);
  return parent?.['callee'] === callee ? String(parent['type']) : undefined;
}

function memberAbove(holder: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(holder);
  if (parent?.['type'] !== 'MemberExpression') return undefined;
  return parent['object'] === holder ? parent : undefined;
}

function chainEndOf(member: NodeRecord): NodeRecord {
  const holder = outermostOf(member);
  const next = memberAbove(holder);
  return next === undefined ? holder : chainEndOf(next);
}

function callForms({ node, global }: GlobalRoot): readonly string[] {
  const root = outermostOf(node);
  const type = callTypeOf(root);
  if (type !== undefined) return [type === 'NewExpression' ? `new ${global}` : global];
  const member = memberAbove(root);
  if (member === undefined) return [];
  const callee = chainEndOf(member);
  if (callTypeOf(callee) !== 'CallExpression') return [];
  const anyMember = `${global}.*`;
  return callee === outermostOf(member)
    ? [`${global}.${keyName(member) ?? ''}`, anyMember]
    : [anyMember];
}

function bareOf(node: unknown): NodeRecord | undefined {
  const target = unwrapped(node);
  return target?.['type'] === 'ChainExpression' ? bareOf(target['expression']) : target;
}

function aliasedCallee(
  context: Context,
  callee: unknown,
  seen: ReadonlySet<NodeRecord>,
): NodeRecord | undefined {
  const target = bareOf(callee);
  const binding = localBindingOf(context, target);
  if (binding === undefined || seen.has(binding.owner)) return target;
  return aliasedCallee(context, binding.value, new Set([...seen, binding.owner]));
}

function createRule(): YagniRule {
  return defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: { airlockDirs: AIRLOCK_DIRS_SCHEMA },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Report a border file with no library call, platform call or out door.',
      },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULT_OPTIONS],
    createOnce: (context) => {
      let belongsInBorder = false;
      let isOutDoor: (callee: unknown) => boolean = () => false;
      return {
        Program(program: Node): void {
          belongsInBorder = importDeclarations(program).some(
            (statement) => importsValue(statement) && isForeign(statement['source']),
          );
          isOutDoor = exportCallees(context, program, OUT_DOOR);
        },
        ImportExpression(node: Node): void {
          belongsInBorder ||= isForeign(asRecord(node)['source']);
        },
        CallExpression(node: Node): void {
          const callee = aliasedCallee(context, asRecord(node)['callee'], new Set());
          belongsInBorder ||= isOutDoor(callee);
        },
        'Program:exit'(program: Node): void {
          if (belongsInBorder) return;
          const [{ airlockDirs }] = readOptions<readonly [Options]>(context, [DEFAULT_OPTIONS]);
          const found = findBorder(context.filename, context.cwd, airlockDirs);
          const border = found.kind === 'ok' ? found.value : panic(causeOf(found));
          if (!isInBorder(context.filename, context.cwd, border)) return;
          const { globalScope } = context.sourceCode.scopeManager;
          const roots = globalScope === null ? [] : globalRoots(globalScope, GLOBAL_NAMES);
          const calls = roots.flatMap(callForms);
          if (calls.some((call) => THROWING_PLATFORM_CALLS.includes(call))) return;
          const first = nodesOf(asRecord(program)['body'])[0] ?? asRecord(program);
          context.report({
            node: asNode(first),
            messageId: 'noLibraryCall',
            data: { borders: [...new Set(border.borders)].join(', ') },
          });
        },
      };
    },
  });
}

export const airlockNeedsLibraryCallRule: YagniRule = Object.freeze(createRule());
