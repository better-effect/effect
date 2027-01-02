import type { CreateOnceRule, ESTree, SourceCode, Variable } from '@oxlint/plugins';
import {
  constDeclarator,
  definitionOf,
  importOf,
  isUnbound,
  variableOf,
} from './fixed-list-bindings.ts';
import type { IdentifierNode } from './fixed-list-bindings.ts';
import { bare, keyOf } from './fixed-list-syntax.ts';
import { isFixedList } from './fixed-list.ts';

export const LOOP_ONLY_TEXT: string = [
  'Every expect of this test is in a loop over a computed list. The test passes when the list is empty.',
  'Fix: check first that the list has rows.',
  '  expect(rows).not.toHaveLength(0);',
].join('\n');

interface Loop {
  readonly node: ESTree.Node;
  readonly source: ESTree.Node;
}

interface Place {
  readonly test: ESTree.Node;
  readonly loop: Loop | undefined;
}

const CASE_NAMES: readonly string[] = Object.freeze(['it', 'test']);
const EXPECT_NAME = 'expect';
const CHECK_NAME = Object.freeze(/^expect(?![a-z])/u);
const CHECK_MEMBERS: readonly string[] = Object.freeze([
  'assertions',
  'hasAssertions',
  'poll',
  'soft',
  'unreachable',
]);
const ASSERT_NAME = 'assert';
const ASSERT_MODULES: readonly string[] = Object.freeze([
  'assert',
  'assert/strict',
  'node:assert',
  'node:assert/strict',
]);
const EACH_METHOD = 'forEach';

function memberRoot(node: ESTree.Node): ESTree.Node {
  const target = bare(node);
  return target.type === 'MemberExpression' ? memberRoot(target.object) : target;
}

function callRoot(node: ESTree.Node): ESTree.Node {
  const target = memberRoot(node);
  if (target.type === 'CallExpression') return callRoot(target.callee);
  return target.type === 'TaggedTemplateExpression' ? callRoot(target.tag) : target;
}

function isAssert(node: IdentifierNode, sourceCode: SourceCode): boolean {
  const imported = importOf(node, sourceCode);
  if (imported === undefined) {
    return node.name === ASSERT_NAME && isUnbound(node.name, node, sourceCode);
  }
  return imported.name === ASSERT_NAME || ASSERT_MODULES.includes(imported.source);
}

function isCheck(call: ESTree.CallExpression, sourceCode: SourceCode): boolean {
  const callee = bare(call.callee);
  const root = memberRoot(callee);
  if (root.type !== 'Identifier') return false;
  if (isAssert(root, sourceCode)) return true;
  const name = importOf(root, sourceCode)?.name ?? root.name;
  if (callee.type !== 'MemberExpression') return CHECK_NAME.test(name);
  if (name !== EXPECT_NAME || bare(callee.object) !== root) return false;
  return CHECK_MEMBERS.includes(keyOf(callee) ?? '');
}

function isCase(callee: ESTree.Node, sourceCode: SourceCode, seen: ReadonlySet<Variable>): boolean {
  const root = callRoot(callee);
  if (root.type !== 'Identifier') return false;
  const imported = importOf(root, sourceCode);
  if (imported !== undefined) {
    return imported.kind !== 'namespace' && CASE_NAMES.includes(imported.name);
  }
  const variable = variableOf(root.name, root, sourceCode);
  if (variable === undefined || variable.defs.length === 0) return CASE_NAMES.includes(root.name);
  const alias = constDeclarator(definitionOf(variable));
  if (alias?.id.type !== 'Identifier' || alias.init === null || seen.has(variable)) return false;
  return isCase(alias.init, sourceCode, new Set([...seen, variable]));
}

function loopAround(parent: ESTree.Node, child: ESTree.Node): Loop | undefined {
  if (parent.type === 'ForOfStatement') {
    return parent.body === child ? { node: parent, source: parent.right } : undefined;
  }
  if (parent.type !== 'CallExpression' || parent.callee === child) return undefined;
  const callee = bare(parent.callee);
  return callee.type === 'MemberExpression' && keyOf(callee) === EACH_METHOD
    ? { node: parent, source: callee.object }
    : undefined;
}

function placeOf(check: ESTree.Node, sourceCode: SourceCode): Place | undefined {
  let loop: Loop | undefined;
  let child = check;
  let parent: ESTree.Node | null = check.parent;
  while (parent !== null) {
    if (parent.type === 'CallExpression' && isCase(parent.callee, sourceCode, new Set())) {
      return { test: parent, loop };
    }
    loop = loopAround(parent, child) ?? loop;
    child = parent;
    parent = child.parent;
  }
  return undefined;
}

function emptyRunOf(
  loops: readonly (Loop | undefined)[],
  sourceCode: SourceCode,
): Loop | undefined {
  const isChecked = loops.some(
    (loop) => loop === undefined || isFixedList(loop.source, sourceCode),
  );
  return isChecked ? undefined : loops[0];
}

export const noLoopOnlyExpect: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow a test that checks nothing when its list is empty' },
    messages: { loopOnly: LOOP_ONLY_TEXT },
    schema: [],
  },
  createOnce(context) {
    const loopsOfTests = new Map<ESTree.Node, (Loop | undefined)[]>();
    return {
      before(): void {
        loopsOfTests.clear();
      },
      CallExpression(node): void {
        if (!isCheck(node, context.sourceCode)) return;
        const place = placeOf(node, context.sourceCode);
        if (place === undefined) return;
        const loops = loopsOfTests.get(place.test) ?? [];
        loops.push(place.loop);
        loopsOfTests.set(place.test, loops);
      },
      'Program:exit'(): void {
        for (const loops of loopsOfTests.values()) {
          const loop = emptyRunOf(loops, context.sourceCode);
          if (loop !== undefined) context.report({ node: loop.node, messageId: 'loopOnly' });
        }
      },
    };
  },
};
