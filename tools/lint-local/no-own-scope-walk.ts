import type { CreateOnceRule, ESTree } from '@oxlint/plugins';

export const OWN_SCOPE_WALK_TEXT: string = [
  'This function walks the scopes by hand. A hand walk misses cases that the shared readers cover.',
  'Fix: call a shared reader and delete the loop.',
  '  the variable: visibleVariable(scopeOf(context, node), name)',
  '  the first variable that passes a test: variableNamed(scope, name, accepts)',
  '  the value behind a name: bindingOf(context, node)',
  'They are in packages/lint/src/kit/ (node-guards.ts, imports.ts, local-binding.ts).',
  'Guide: ai-sdlc/repository/knowledge/code.md, section "Names in lint rules"',
].join('\n');

const READERS: readonly string[] = Object.freeze(['get', 'has']);
const VARIABLES = 'set';
const PARENT_SCOPE = 'upper';

type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

interface Frame {
  readonly name: string | undefined;
  readonly reads: ESTree.Node[];
  climbs: boolean;
}

function unwrapChain(node: ESTree.Node): ESTree.Node {
  return node.type === 'ChainExpression' ? node.expression : node;
}

function memberNamed(
  node: ESTree.Node,
  names: readonly string[],
): ESTree.MemberExpression | undefined {
  const target = unwrapChain(node);
  if (target.type !== 'MemberExpression' || target.computed) return undefined;
  const { property } = target;
  return property.type === 'Identifier' && names.includes(property.name) ? target : undefined;
}

function readsScopeSet(node: ESTree.CallExpression): boolean {
  const reader = memberNamed(node.callee, READERS);
  return reader !== undefined && memberNamed(reader.object, [VARIABLES]) !== undefined;
}

const isParentScope = (node: ESTree.Node): boolean =>
  memberNamed(node, [PARENT_SCOPE]) !== undefined;

function nameOfFunction(node: FunctionNode): string | undefined {
  if (node.type !== 'ArrowFunctionExpression' && node.id !== null) return node.id.name;
  const { parent } = node;
  return parent.type === 'VariableDeclarator' && parent.id.type === 'Identifier'
    ? parent.id.name
    : undefined;
}

const callsItself = (node: ESTree.CallExpression, frame: Frame): boolean =>
  frame.name !== undefined &&
  node.callee.type === 'Identifier' &&
  node.callee.name === frame.name &&
  node.arguments.some(isParentScope);

export const noOwnScopeWalk: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow a hand-written walk over the scopes in a lint rule' },
    messages: { ownWalk: OWN_SCOPE_WALK_TEXT },
    schema: [],
  },
  createOnce(context) {
    let frames: Frame[] = [];

    function enter(name: string | undefined): void {
      frames.push({ name, reads: [], climbs: false });
    }

    function leave(): void {
      const frame = frames.pop();
      if (frame?.climbs !== true) return;
      for (const node of frame.reads) context.report({ node, messageId: 'ownWalk' });
    }

    const enterFunction = (node: FunctionNode): void => {
      enter(nameOfFunction(node));
    };

    return {
      Program(): void {
        frames = [];
        enter(undefined);
      },
      'Program:exit': leave,
      FunctionDeclaration: enterFunction,
      'FunctionDeclaration:exit': leave,
      FunctionExpression: enterFunction,
      'FunctionExpression:exit': leave,
      ArrowFunctionExpression: enterFunction,
      'ArrowFunctionExpression:exit': leave,
      AssignmentExpression(node): void {
        const frame = frames.at(-1);
        if (frame !== undefined && isParentScope(node.right)) frame.climbs = true;
      },
      CallExpression(node): void {
        const frame = frames.at(-1);
        if (frame === undefined) return;
        if (readsScopeSet(node)) frame.reads.push(node);
        if (callsItself(node, frame)) frame.climbs = true;
      },
    };
  },
};
