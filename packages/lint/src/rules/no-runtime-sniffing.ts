import type { Context } from '@oxlint/plugins';
import { asNode, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** Per global, the members whose value is the name or version of the runtime (PC-011). */
export const SNIFFED_MEMBERS: ReadonlyMap<string, readonly string[]> = new Map([
  ['process', ['version', 'versions', 'release']],
  ['navigator', ['userAgent', 'userAgentData']],
  ['Deno', ['version']],
  ['Bun', ['version']],
]);

/** TypeScript syntax that is erased and leaves its operand the same place to read, write or delete. */
const ERASED_WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

type GlobalScope = NonNullable<Context['sourceCode']['scopeManager']['globalScope']>;

/** A plain dotted access to a sniffed member, with the `global.member` text that names it. */
interface SniffedAccess {
  readonly member: NodeRecord;
  readonly name: string;
}

/**
 * The identifiers that mean a sniffed global itself: the reference is unresolved, or it resolves to
 * a global variable that the source never defines (a lib or configured global).
 */
function globalIdentifiers(globalScope: GlobalScope): ReadonlySet<NodeRecord> {
  const references = [
    ...globalScope.through,
    ...globalScope.variables
      .filter((variable) => variable.defs.length === 0)
      .flatMap((variable) => variable.references),
  ];
  return new Set(
    references
      .map((reference) => reference.identifier as unknown as NodeRecord)
      .filter((identifier) => SNIFFED_MEMBERS.has(String(identifier['name']))),
  );
}

/** The access made directly on `root`; an optional or computed access is not one (Q89.5, #613). */
function sniffedAccess(root: NodeRecord): SniffedAccess | undefined {
  const member = parentOf(root);
  if (member?.['type'] !== 'MemberExpression' || member['object'] !== root) return undefined;
  const property = member['property'];
  if (member['computed'] === true || member['optional'] === true || !isRecord(property)) {
    return undefined;
  }
  const global = String(root['name']);
  const key = String(property['name']);
  return SNIFFED_MEMBERS.get(global)?.includes(key) === true
    ? { member, name: `${global}.${key}` }
    : undefined;
}

/** The outermost expression that is still `member` once the types around it are erased. */
function unwrapped(member: NodeRecord): NodeRecord {
  let current = member;
  let parent = parentOf(current);
  while (parent !== undefined && ERASED_WRAPPERS.has(String(parent['type']))) {
    current = parent;
    parent = parentOf(current);
  }
  return current;
}

/** True when the access only writes or removes the member, so its value is never read. */
function isWriteOnly(member: NodeRecord): boolean {
  const operand = unwrapped(member);
  const parent = parentOf(operand);
  if (parent === undefined) return false;
  switch (parent['type']) {
    case 'AssignmentExpression':
      return parent['operator'] === '=' && parent['left'] === operand;
    case 'ForOfStatement':
    case 'ForInStatement':
      return parent['left'] === operand;
    case 'UnaryExpression':
      return parent['operator'] === 'delete' && parent['argument'] === operand;
    default:
      return false;
  }
}

/** Reports source that reads the name or version of the runtime instead of testing for a feature (PC-011). */
export const noRuntimeSniffingRule: YagniRule = defineYagniRule({
  name: 'no-runtime-sniffing',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description: 'Report reads of the runtime name or version; test for the feature instead.',
    },
    messages: messagesOf('no-runtime-sniffing'),
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(): void {
      const { globalScope } = context.sourceCode.scopeManager;
      if (globalScope === null) return;
      for (const root of globalIdentifiers(globalScope)) {
        const access = sniffedAccess(root);
        if (access === undefined || isWriteOnly(access.member)) continue;
        context.report({
          node: asNode(access.member),
          messageId: 'runtimeSniffing',
          data: { name: access.name },
        });
      }
    },
  }),
});
