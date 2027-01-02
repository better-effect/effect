import { asNode, identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { writtenApartFromDeclaration } from '../../kit/core-callee.ts';
import { applyEdits } from '../../kit/edits.ts';
import { isInsideEffectGenerator } from '../../kit/effect-bindings.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { opNameAt, withOpName } from '../../kit/op-naming.ts';
import { isRandomDraw, randomDrawText } from '../../kit/random-draw.ts';
import { isTestFile } from '../../kit/test-file.ts';
import { argumentsOf, textOf } from './clock-context.ts';
import type { ClockContext } from './clock-context.ts';
import { memberOf } from './duration.ts';
import type { Plan } from './plan.ts';
import { runOptionsEdit } from './run-options.ts';

function seedOf(call: NodeRecord, context: ClockContext): NodeRecord | undefined {
  const use = memberOf(call['callee'], context.bindings);
  if (use?.member !== 'withSeed' || !isTestFile(context.filename)) return undefined;
  const args = argumentsOf(call);
  const isPlain = args.length === 2 && args.every((arg) => arg['type'] !== 'SpreadElement');
  return isPlain ? args[1] : undefined;
}

function seedPlan(call: NodeRecord, seed: NodeRecord, context: ClockContext): Plan | undefined {
  const run = parentOf(call);
  if (run?.['type'] !== 'CallExpression' || argumentsOf(run)[0] !== call) return undefined;
  const { sourceCode } = context;
  if (identifierName(run['callee']) !== emittedName(sourceCode, 'run')) return undefined;
  const fake = `${emittedName(sourceCode, 'fakeRandom')}({ seed: ${textOf(context, seed)} })`;
  const edits = runOptionsEdit(context, run, { key: 'random', text: `random: ${fake}` });
  if (edits === undefined) return undefined;
  const range = rangeOf(run);
  const text = applyEdits(sourceCode, range, edits);
  return { messageId: 'autoFakeRandom', auto: true, fix: { range, text } };
}

function isVar(definition: { readonly parent?: unknown }): boolean {
  return isRecord(definition.parent) && definition.parent['kind'] === 'var';
}

function canChangeLater(bound: NodeRecord, context: ClockContext): boolean {
  const name = identifierName(bound);
  if (name === undefined) return false;
  const variable = visibleVariable(scopeAt(context.sourceCode, bound), name);
  if (variable === undefined) return false;
  return writtenApartFromDeclaration(variable) || variable.defs.some(isVar);
}

function drawPlan(node: NodeRecord, context: ClockContext): Plan | undefined {
  const { bindings, sourceCode, filename } = context;
  if (!isRandomDraw(node, bindings) || isInsideEffectGenerator(asNode(node), bindings)) {
    return undefined;
  }
  const text = randomDrawText(node, context, 'random()');
  const isLate = argumentsOf(node).some((bound) => canChangeLater(bound, context));
  if (text === undefined || isLate) return { messageId: 'fallbackRandom', auto: false };
  const written = `${emittedName(sourceCode, 'op')}()(async ({ random }) => ${text})`;
  const named = withOpName(written, opNameAt(node, filename, sourceCode.text));
  return { messageId: 'autoRandom', auto: true, fix: { range: rangeOf(node), text: named } };
}

export function randomPlan(node: NodeRecord, context: ClockContext): Plan | undefined {
  if (parentOf(node)?.['callee'] === node) return undefined;
  const seed = seedOf(node, context);
  return seed === undefined ? drawPlan(node, context) : seedPlan(node, seed, context);
}
