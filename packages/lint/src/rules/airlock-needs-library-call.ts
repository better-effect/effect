import type { Context, Node } from '@oxlint/plugins';
import { causeOf, panic } from '@better-effect/kernel';
import { findBorder } from '../airlocks/border-search.ts';
import { AIRLOCK_DIRS_DESCRIPTION, isInBorder } from '../kit/airlock-border.ts';
import {
  asNode,
  asRecord,
  isRecord,
  literalOf,
  nameOrValueOf,
  nodesOf,
  parentOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { replacesMember, writtenApartFromDeclaration } from '../kit/core-callee.ts';
import type { ScopeVariable } from '../kit/core-callee.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { exportCallees } from '../kit/export-calls.ts';
import type { ExportOrigin } from '../kit/export-calls.ts';
import { keyName } from '../kit/failure-provenance.ts';
import { importDeclarations, scopeOf } from '../kit/imports.ts';
import { localBindingOf, unwrapped } from '../kit/local-binding.ts';
import { visibleVariable } from '../kit/node-guards.ts';
import { ERASED_WRAPPERS, GLOBAL_HOLDERS, globalRoots } from '../kit/platform-globals.ts';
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
  'indexedDB.*',
]);

const GLOBAL_NAMES: ReadonlySet<string> = new Set(
  THROWING_PLATFORM_CALLS.map((call) => call.replace('new ', '').split('.')[0] ?? call),
);

const ROOT_NAMES: ReadonlySet<string> = new Set([...GLOBAL_NAMES, ...GLOBAL_HOLDERS]);

const INJECTED_GLOBAL = 'indexedDB';

const OUT_DOOR: ExportOrigin = Object.freeze({ name: 'unwrap', modules: Object.freeze([]) });

const OWN_SPECIFIER = Object.freeze(/^(?:\.{1,2}(?:\/|$)|[#~]|@\/|@better-effect\/)/);

const AIRLOCK_DIRS_SCHEMA = Object.freeze({
  type: 'array',
  items: Object.freeze({ type: 'string', minLength: 1 }),
  description: AIRLOCK_DIRS_DESCRIPTION,
} as const);

interface Options {
  readonly airlockDirs: readonly string[];
}

export const DEFAULT_AIRLOCK_NEEDS_LIBRARY_CALL_OPTIONS: Options = Object.freeze({
  airlockDirs: Object.freeze([]),
});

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

function isCalleeWrapper(type: string): boolean {
  return (
    ERASED_WRAPPERS.has(type) ||
    type === 'ChainExpression' ||
    type === 'ParenthesizedExpression' ||
    type === 'TSInstantiationExpression'
  );
}

function keyOf(member: NodeRecord): string | undefined {
  return member['computed'] === true ? literalOf(unwrapped(member['property'])) : keyName(member);
}

function outermostOf(node: NodeRecord): NodeRecord {
  let current = node;
  let parent = parentOf(current);
  while (parent !== undefined && isCalleeWrapper(String(parent['type']))) {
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
    ? [`${global}.${keyOf(member) ?? ''}`, anyMember]
    : [anyMember];
}

function heldRoot(root: GlobalRoot): GlobalRoot | undefined {
  if (!GLOBAL_HOLDERS.has(root.global)) return root;
  const member = memberAbove(outermostOf(root.node));
  if (member === undefined) return undefined;
  const global = keyOf(member);
  return global !== undefined && GLOBAL_NAMES.has(global) ? { node: member, global } : undefined;
}

function callsOf(root: GlobalRoot): readonly string[] {
  const held = heldRoot(root);
  return held === undefined ? [] : callForms(held);
}

function bareOf(node: unknown): NodeRecord | undefined {
  const target = unwrapped(node);
  return target?.['type'] === 'ChainExpression' ? bareOf(target['expression']) : target;
}

function memberWith(object: unknown, key: string): NodeRecord {
  return {
    type: 'MemberExpression',
    computed: false,
    object: bareOf(object),
    property: { type: 'Identifier', name: key },
  };
}

function keyedMember(target: NodeRecord | undefined): NodeRecord | undefined {
  if (target?.['type'] !== 'MemberExpression') return target;
  const key = keyOf(target);
  return key === undefined ? target : memberWith(target['object'], key);
}

function bindsName(property: NodeRecord, name: string): boolean {
  const value = property['value'];
  if (!isRecord(value)) return false;
  const bound = value['type'] === 'AssignmentPattern' ? value['left'] : value;
  return isRecord(bound) && bound['name'] === name;
}

function patternKey(property: NodeRecord): string | undefined {
  return property['computed'] === true
    ? literalOf(unwrapped(property['key']))
    : nameOrValueOf(property['key']);
}

function declaratorOf(context: Context, identifier: NodeRecord): NodeRecord | undefined {
  const name = String(identifier['name']);
  const definition = visibleVariable(scopeOf(context, identifier), name)?.defs[0];
  if (definition?.type !== 'Variable') return undefined;
  const node: unknown = definition.node;
  return isRecord(node) ? node : undefined;
}

function constPatternOf(declarator: NodeRecord): NodeRecord | undefined {
  const declaration = declarator['parent'];
  const pattern = declarator['id'];
  if (!isRecord(declaration) || declaration['kind'] !== 'const') return undefined;
  return isRecord(pattern) && pattern['type'] === 'ObjectPattern' ? pattern : undefined;
}

function keyBoundTo(pattern: NodeRecord, name: string): string | undefined {
  const property = nodesOf(pattern['properties']).find(
    (candidate) => candidate['type'] === 'Property' && bindsName(candidate, name),
  );
  return property === undefined ? undefined : patternKey(property);
}

function destructuredMember(
  context: Context,
  target: NodeRecord | undefined,
): NodeRecord | undefined {
  if (target?.['type'] !== 'Identifier') return undefined;
  const declarator = declaratorOf(context, target);
  if (declarator === undefined) return undefined;
  const pattern = constPatternOf(declarator);
  if (pattern === undefined) return undefined;
  const key = keyBoundTo(pattern, String(target['name']));
  return key === undefined ? undefined : memberWith(declarator['init'], key);
}

function aliasedCallee(
  context: Context,
  callee: unknown,
  seen: ReadonlySet<NodeRecord>,
): NodeRecord | undefined {
  const target = bareOf(callee);
  const binding = localBindingOf(context, target);
  if (binding === undefined || seen.has(binding.owner)) {
    return destructuredMember(context, target) ?? keyedMember(target);
  }
  return aliasedCallee(context, binding.value, new Set([...seen, binding.owner]));
}

function isUnreplacedParameter(variable: ScopeVariable | undefined): boolean {
  if (variable?.defs.length !== 1 || variable.defs[0]?.type !== 'Parameter') return false;
  return !writtenApartFromDeclaration(variable) && !replacesMember(variable, INJECTED_GLOBAL);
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
    },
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
        MemberExpression(node: Node): void {
          if (belongsInBorder) return;
          const member = asRecord(node);
          if (keyOf(member) !== INJECTED_GLOBAL) return;
          const host = bareOf(member['object']);
          if (host?.['type'] !== 'Identifier') return;
          const variable = visibleVariable(scopeOf(context, host), String(host['name']));
          if (!isUnreplacedParameter(variable)) return;
          belongsInBorder = callForms({ node: member, global: INJECTED_GLOBAL }).some((call) =>
            THROWING_PLATFORM_CALLS.includes(call),
          );
        },
        'Program:exit'(program: Node): void {
          if (belongsInBorder) return;
          const [{ airlockDirs }] = readOptions<readonly [Options]>(context, [
            DEFAULT_AIRLOCK_NEEDS_LIBRARY_CALL_OPTIONS,
          ]);
          const found = findBorder(context.filename, context.cwd, airlockDirs);
          const border = found.kind === 'ok' ? found.value : panic(causeOf(found));
          if (!isInBorder(context.filename, context.cwd, border)) return;
          const { globalScope } = context.sourceCode.scopeManager;
          const roots = globalScope === null ? [] : globalRoots(globalScope, ROOT_NAMES);
          const calls = roots.flatMap(callsOf);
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
