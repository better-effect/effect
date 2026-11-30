import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { hoistsFromGenerator } from '../migrate-cache/hoist.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** True for a call of `Cache.make` / `Cache.makeWith` (any local name of the `effect` import). */
function isConstruction(node: unknown, bindings: Bindings): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const used = effectMemberOf(node['callee'], bindings);
  return isMember(used, 'Cache', 'make') || isMember(used, 'Cache', 'makeWith');
}

/** True for a construction or `Effect.map(<construction>, f)`: the operands migrate-cache turns into a memo it can hoist. */
function isMemoOperand(node: unknown, bindings: Bindings): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  if (isConstruction(node, bindings)) return true;
  const args = node['arguments'] as readonly unknown[];
  return (
    isMember(effectMemberOf(node['callee'], bindings), 'Effect', 'map') &&
    args.length === 2 &&
    isConstruction(args[0], bindings)
  );
}

/** The declarator of a `const` declaration with exactly one declarator; undefined for anything else. */
function soleConst(statement: NodeRecord): NodeRecord | undefined {
  const declarations = statement['declarations'];
  return statement['type'] === 'VariableDeclaration' &&
    statement['kind'] === 'const' &&
    Array.isArray(declarations) &&
    declarations.length === 1
    ? (declarations[0] as NodeRecord)
    : undefined;
}

/** `[name, yield, operand]` of `const name = yield* <operand>` alone in its declaration; undefined otherwise. */
function yieldedConst(
  statement: NodeRecord,
): readonly [string, NodeRecord, NodeRecord] | undefined {
  const declarator = soleConst(statement);
  const id = declarator?.['id'];
  const init = declarator?.['init'];
  if (!isRecord(id) || id['type'] !== 'Identifier' || !isRecord(init)) return undefined;
  const operand = init['argument'];
  return init['type'] === 'YieldExpression' && init['delegate'] === true && isRecord(operand)
    ? [String(id['name']), init, operand]
    : undefined;
}

/**
 * Locals of the generator body that migrate-cache moves to module level after this rule (T-1317, T-1399):
 * `const name = yield* Cache.make(...)` or `yield* Effect.map(Cache.make(...), f)` as a statement of the body, when
 * the hoist will take it. Such a name is in scope at the op spec, so a spec entry may name it (T-1395).
 */
export function hoistedMemos(body: NodeRecord, bindings: Bindings): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of body['body'] as readonly NodeRecord[]) {
    const found = yieldedConst(statement);
    if (found === undefined) continue;
    const [name, wrapper, operand] = found;
    if (isMemoOperand(operand, bindings) && hoistsFromGenerator(operand, wrapper)) names.add(name);
  }
  return names;
}
