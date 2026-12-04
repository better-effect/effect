import { asNode, identifierName, isRecord, parentOf, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { keyName } from '../kit/failure-provenance.ts';
import { chainResult, globalRoots, isWriteOnly, nodesOf } from '../kit/platform-globals.ts';
import type { GlobalRoot } from '../kit/platform-globals.ts';
import { messagesOf } from '../catalogue.ts';

/** Per global, the members whose value is the name or version of the runtime (PC-011). */
export const SNIFFED_MEMBERS: ReadonlyMap<string, readonly string[]> = new Map([
  ['process', ['version', 'versions', 'release']],
  ['navigator', ['userAgent', 'userAgentData']],
  ['Deno', ['version']],
  ['Bun', ['version']],
]);

const SNIFFED_NAMES: ReadonlySet<string> = new Set(SNIFFED_MEMBERS.keys());

/** A read of a sniffed member: the node to report and the `global.member` text that names it. */
interface SniffedAccess {
  readonly member: NodeRecord;
  readonly name: string;
}

/** The read of `key` from `global` at `node`, when that member is a sniffed one. */
function sniffedRead(
  global: string,
  key: string | undefined,
  node: NodeRecord,
): SniffedAccess | undefined {
  if (key === undefined || SNIFFED_MEMBERS.get(global)?.includes(key) !== true) return undefined;
  return { member: node, name: `${global}.${key}` };
}

/** The access made directly on the root; an optional access is not one (Q89.5), nor is an unknown key. */
function sniffedAccess({ node, global }: GlobalRoot): SniffedAccess | undefined {
  const holder = chainResult(node);
  const member = parentOf(holder);
  if (member?.['type'] !== 'MemberExpression' || member['object'] !== holder) return undefined;
  return member['optional'] === true ? undefined : sniffedRead(global, keyName(member), member);
}

/** The object pattern that takes its properties from `node`, in a declaration or a plain assignment. */
function patternReading(root: NodeRecord): NodeRecord | undefined {
  const node = chainResult(root);
  const parent = parentOf(node);
  let pattern: unknown;
  if (parent?.['type'] === 'VariableDeclarator' && parent['init'] === node) pattern = parent['id'];
  if (parent?.['type'] === 'AssignmentExpression' && parent['right'] === node) {
    pattern = parent['operator'] === '=' ? parent['left'] : undefined;
  }
  return isRecord(pattern) && pattern['type'] === 'ObjectPattern' ? pattern : undefined;
}

/** The text of a property key the source spells out: a name, or a literal in or outside brackets. */
function patternKey(property: NodeRecord): string | undefined {
  const { key, computed } = property;
  return (computed === true ? undefined : identifierName(key)) ?? stringTextOf(key);
}

/** The sniffed members that destructuring takes from the root, each reported on its property. */
function destructuredReads({ node, global }: GlobalRoot): readonly SniffedAccess[] {
  return nodesOf(patternReading(node)?.['properties'])
    .filter((property) => property['type'] === 'Property')
    .flatMap((property) => sniffedRead(global, patternKey(property), property) ?? []);
}

/** Every read of a sniffed member that starts at the root, a sniffed global or the member of a holder that names it. */
function readsFrom(root: GlobalRoot): readonly SniffedAccess[] {
  const access = sniffedAccess(root);
  const direct = access === undefined || isWriteOnly(access.member) ? [] : [access];
  return [...direct, ...destructuredReads(root)];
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
      for (const access of globalRoots(globalScope, SNIFFED_NAMES).flatMap(readsFrom)) {
        context.report({
          node: asNode(access.member),
          messageId: 'runtimeSniffing',
          data: { name: access.name },
        });
      }
    },
  }),
});
