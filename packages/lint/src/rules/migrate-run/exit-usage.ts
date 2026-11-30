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

/** `text` (a conditional expression) parenthesised unless the parent of `node` takes it bare. */
export function wrapTernary(node: NodeRecord, text: string): string {
  return wrap(node, text, TERNARY_SAFE);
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

/** Result of reading the uses of an exit variable. */
export interface ExitUsage {
  /** Replacements for the uses that have a direct rewrite. */
  readonly edits: readonly ExitEdit[];
  /** Nodes of the uses that have no automatic rewrite (the value stays a result read by `kind` there). */
  readonly unrecognised: readonly NodeRecord[];
}

/**
 * Reads every use of the exit variable declared by `declarator`: `Exit.isFailure(e)`, `Exit.isSuccess(e)`,
 * `e.value` and `Cause.squash(e.cause)` have a rewrite; any other use is returned as unrecognised.
 * Undefined when the declarator is not a plain identifier or has no variable.
 */
export function exitUsage(
  sourceCode: SourceCode,
  declarator: NodeRecord,
  bindings: Bindings,
): ExitUsage | undefined {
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
  const unrecognised: NodeRecord[] = [];
  for (const reference of variable.references) {
    const identifier = reference.identifier as unknown as NodeRecord;
    if (identifier === id) continue;
    const parent = parentOf(identifier);
    if (reference.isWrite() || parent === undefined) {
      unrecognised.push(identifier);
    } else if (parent['type'] === 'CallExpression' && soleArgument(parent) === identifier) {
      const member = memberOf(parent, bindings);
      if (member === 'Exit.isFailure' || member === 'Exit.isSuccess') {
        const compare = member === 'Exit.isFailure' ? '!==' : '===';
        edits.push({
          range: rangeOf(parent),
          text: wrap(parent, `${name}.kind ${compare} 'ok'`, COMPARE_SAFE),
        });
      } else unrecognised.push(parent);
    } else if (
      parent['type'] === 'MemberExpression' &&
      parent['object'] === identifier &&
      parent['computed'] !== true &&
      isRecord(parent['property'])
    ) {
      const property = parent['property']['name'];
      if (property === 'value') continue;
      const squash = parentOf(parent);
      if (
        property === 'cause' &&
        squash !== undefined &&
        squash['type'] === 'CallExpression' &&
        soleArgument(squash) === parent &&
        memberOf(squash, bindings) === 'Cause.squash'
      ) {
        const text = `${name}.kind === 'aborted' ? ${name}.reason : ${name}.kind === 'defect' ? ${name}.defect : ${name}.error`;
        edits.push({ range: rangeOf(squash), text: wrap(squash, text, TERNARY_SAFE) });
      } else unrecognised.push(parent);
    } else unrecognised.push(parent);
  }
  return { edits, unrecognised };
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
