import type { SourceCode } from '@oxlint/plugins';
import { childNodes, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isEmitted } from '../../kit/emitted-names.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import {
  FAKE_CLOCK_NAME,
  isClockEffectLayerCall,
  isClockLayerCall,
  isTestClockLayerCall,
} from './clock.ts';
import type { ClockContext } from './clock.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** How far a constant or helper may point to another one before the search gives up. */
const MAX_HOPS = 3;

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' && typeof node['name'] === 'string'
    ? node['name']
    : undefined;
}

/** True for a call that creates a clock: `fakeClock(...)`, a clock layer, or `TestClock.layer()`. */
function isClockCall(node: unknown, context: ClockContext): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  return (
    isEmitted(nameOf(node['callee']), FAKE_CLOCK_NAME) ||
    isClockLayerCall(node, context) ||
    isClockEffectLayerCall(node, context) ||
    isTestClockLayerCall(node, context.bindings)
  );
}

/** The expression a function returns when its body is one expression or one `return`; undefined for any other body. */
function returnedExpression(fn: unknown): unknown {
  if (!isRecord(fn)) return undefined;
  if (fn['type'] !== 'ArrowFunctionExpression' && fn['type'] !== 'FunctionExpression') {
    return undefined;
  }
  const body = fn['body'];
  if (!isRecord(body) || body['type'] !== 'BlockStatement') return body;
  const statements = Array.isArray(body['body']) ? (body['body'] as readonly unknown[]) : [];
  const only = statements.length === 1 ? statements[0] : undefined;
  return isRecord(only) && only['type'] === 'ReturnStatement' ? only['argument'] : undefined;
}

/** What a same-file name is bound to: the `init` of a `const`, or the function of a `function` declaration. */
function definitionOf(program: NodeRecord, name: string): unknown {
  const stack: NodeRecord[] = [program];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current['type'] === 'VariableDeclarator' && nameOf(current['id']) === name) {
      return current['init'];
    }
    if (current['type'] === 'FunctionDeclaration' && nameOf(current['id']) === name) {
      return { type: 'FunctionExpression', body: current['body'] };
    }
    stack.push(...childNodes(current));
  }
  return undefined;
}

function fixtureAt(
  node: unknown,
  context: ClockContext,
  program: NodeRecord,
  hops: number,
): boolean {
  if (hops > MAX_HOPS || !isRecord(node)) return false;
  if (isClockCall(node, context)) return true;
  if (node['type'] === 'Identifier') {
    const name = nameOf(node);
    const init = name === undefined ? undefined : definitionOf(program, name);
    return init !== undefined && fixtureAt(init, context, program, hops + 1);
  }
  if (node['type'] !== 'CallExpression') return false;
  const helper = nameOf(node['callee']);
  const definition = helper === undefined ? undefined : definitionOf(program, helper);
  return fixtureAt(returnedExpression(definition), context, program, hops + 1);
}

/**
 * True when `node` is a clock fixture: a `fakeClock(...)` call or clock layer, a constant of the same file bound to
 * one, or a call of a same-file helper whose body is one. A helper from another file is not known, so it is not one.
 */
export function isClockFixture(
  node: NodeRecord,
  sourceCode: SourceCode,
  bindings: Bindings,
): boolean {
  const context: ClockContext = { bindings, sourceCode, filename: '', clockName: undefined };
  return fixtureAt(node, context, sourceCode.ast as unknown as NodeRecord, 0);
}
