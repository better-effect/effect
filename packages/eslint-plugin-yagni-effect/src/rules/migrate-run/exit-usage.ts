import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];

/** One text replacement. */
export interface ExitEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** Node types whose direct child expression may be a comparison without parentheses. */
const COMPARE_SAFE: ReadonlySet<string> = new Set([
  'IfStatement',
  'WhileStatement',
  'LogicalExpression',
  'ConditionalExpression',
  'ExpressionStatement',
  'ReturnStatement',
  'VariableDeclarator',
  'CallExpression',
  'ArrowFunctionExpression',
  'AwaitExpression',
]);

/** Node types whose direct child expression may be a conditional chain without parentheses. */
const TERNARY_SAFE: ReadonlySet<string> = new Set([
  'ExpressionStatement',
  'ReturnStatement',
  'VariableDeclarator',
  'CallExpression',
  'ArrowFunctionExpression',
]);

function wrap(node: NodeRecord, text: string, safe: ReadonlySet<string>): string {
  const parent = parentOf(node);
  const bare = parent !== undefined && safe.has(String(parent['type']));
  return bare ? text : `(${text})`;
}

function memberOf(call: NodeRecord, bindings: Bindings): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use === undefined ? undefined : `${use.module}.${use.member}`;
}

function soleArgument(call: NodeRecord): NodeRecord | undefined {
  const args = call['arguments'];
  if (!Array.isArray(args) || args.length !== 1) return undefined;
  const first: unknown = args[0];
  return isRecord(first) ? first : undefined;
}

/** True when `call` sits in the consequent of an `if (Exit.isFailure(<name>))`. */
function guardedByFailureCheck(call: NodeRecord, name: string, bindings: Bindings): boolean {
  let child: NodeRecord = call;
  let current = parentOf(call);
  while (current !== undefined) {
    if (current['type'] === 'IfStatement' && current['consequent'] === child) {
      const test = current['test'];
      if (isRecord(test) && test['type'] === 'CallExpression') {
        const argument = soleArgument(test);
        if (
          memberOf(test, bindings) === 'Exit.isFailure' &&
          argument?.['type'] === 'Identifier' &&
          argument['name'] === name
        ) {
          return true;
        }
      }
    }
    child = current;
    current = parentOf(current);
  }
  return false;
}

/**
 * Edits that migrate every use of the exit variable declared by `declarator`, or undefined when some use is
 * not recognised: `Exit.isFailure(e)`, `Exit.isSuccess(e)`, `e.value`, and a guarded `Cause.squash(e.cause)`.
 */
export function exitUsageEdits(
  sourceCode: SourceCode,
  declarator: NodeRecord,
  bindings: Bindings,
): readonly ExitEdit[] | undefined {
  const id = declarator['id'];
  if (!isRecord(id) || id['type'] !== 'Identifier' || typeof id['name'] !== 'string') {
    return undefined;
  }
  const name = id['name'];
  const variable = sourceCode
    .getDeclaredVariables(declarator as unknown as DeclaredNode)
    .find((candidate) => candidate.name === name);
  if (variable === undefined) return undefined;
  const edits: ExitEdit[] = [];
  for (const reference of variable.references) {
    const identifier = reference.identifier as unknown as NodeRecord;
    if (identifier === id) continue;
    if (reference.isWrite()) return undefined;
    const parent = parentOf(identifier);
    if (parent === undefined) return undefined;
    if (parent['type'] === 'CallExpression' && soleArgument(parent) === identifier) {
      const member = memberOf(parent, bindings);
      if (member !== 'Exit.isFailure' && member !== 'Exit.isSuccess') return undefined;
      const compare = member === 'Exit.isFailure' ? '!==' : '===';
      edits.push({
        range: rangeOf(parent),
        text: wrap(parent, `${name}.kind ${compare} 'ok'`, COMPARE_SAFE),
      });
    } else if (
      parent['type'] === 'MemberExpression' &&
      parent['object'] === identifier &&
      parent['computed'] !== true &&
      isRecord(parent['property'])
    ) {
      const property = parent['property']['name'];
      if (property === 'value') continue;
      if (property !== 'cause') return undefined;
      const squash = parentOf(parent);
      if (
        squash === undefined ||
        squash['type'] !== 'CallExpression' ||
        soleArgument(squash) !== parent ||
        memberOf(squash, bindings) !== 'Cause.squash' ||
        !guardedByFailureCheck(squash, name, bindings)
      ) {
        return undefined;
      }
      const text = `${name}.kind === 'failure' ? ${name}.error : ${name}.kind === 'defect' ? ${name}.defect : ${name}.reason`;
      edits.push({ range: rangeOf(squash), text: wrap(squash, text, TERNARY_SAFE) });
    } else return undefined;
  }
  return edits;
}

/** Declarator receiving `await <call>` (`const exit = await Effect.runPromiseExit(...)`), when the run has that shape. */
export function declaratorOfAwaitedRun(call: Node): NodeRecord | undefined {
  const record = call as unknown as NodeRecord;
  const awaited = parentOf(record);
  if (awaited === undefined || awaited['type'] !== 'AwaitExpression') return undefined;
  const declarator = parentOf(awaited);
  return declarator !== undefined && declarator['type'] === 'VariableDeclarator'
    ? declarator
    : undefined;
}
