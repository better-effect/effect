import { asNode, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator } from '../../kit/effect-bindings.ts';
import { declaredNames, emittedNameAt } from '../../kit/emitted-names.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { awaitedUseOf, sameNode, syncImportEdit } from './gate.ts';
import type { GateEdit } from './gate.ts';
import { freshName, unwrapGateValue } from './gate-bindings.ts';
import { makerEdits, typeArgumentOf } from './observable-maker.ts';
import { isNarrowed } from './observable-narrowing.ts';
import { referenceEdits } from './observable-references.ts';
import {
  isCallOf,
  isWrittenUndefined,
  memberOf,
  nameOf,
  onlyDeclaration,
  OPTION_VALUE,
  UNDEFINED_VALUE,
} from './observable-shared.ts';
import type { Held, ObservableEnv, ValueType } from './observable-shared.ts';

export type ObservablePlan =
  | { readonly kind: 'auto'; readonly edits: readonly GateEdit[] }
  | { readonly kind: 'pending' }
  | { readonly kind: 'manual'; readonly name: string; readonly reason: string };

const FIRST_ONLY: ReadonlySet<string> = new Set(['get', 'getUnsafe', 'changes']);
const UNDEFINED_TYPES: ReadonlySet<string> = new Set([
  'TSUndefinedKeyword',
  'TSVoidKeyword',
  'TSUnknownKeyword',
  'TSAnyKeyword',
]);

const NO_CONST = 'no plain `const` in a block holds it';
const STRAY = 'the call that makes it cannot be followed';
const NO_IMPORT = 'the file has no better-effect import that shows the import style';
const NARROWED =
  'one function uses it more than once, and the compiler would narrow its type between the uses';
const NESTED = 'two of its uses are nested in one another';

function inGenerator(env: ObservableEnv, node: unknown): boolean {
  return isRecord(node) && isInsideEffectGenerator(asNode(node), env.bindings);
}

function holdsMaker(env: ObservableEnv, node: unknown): boolean {
  if (!isRecord(node)) return false;
  const value = unwrapGateValue(node);
  if (value['type'] === 'AwaitExpression' || value['type'] === 'YieldExpression') {
    return holdsMaker(env, value['argument']);
  }
  if (value['type'] !== 'CallExpression') return false;
  const args = nodesOf(value['arguments']);
  return memberOf(env, value) === 'make' || (args.length === 1 && holdsMaker(env, args[0]));
}

function isFollowed(env: ObservableEnv, node: unknown): boolean {
  const value = isRecord(node) ? unwrapGateValue(node) : undefined;
  if (value?.['type'] !== 'Identifier') return false;
  const variable = visibleVariable(scopeAt(env.sourceCode, value), String(value['name']));
  return (
    variable?.defs.some((definition) => {
      const declarator: unknown = definition.node;
      return (
        isRecord(declarator) &&
        declarator['type'] === 'VariableDeclarator' &&
        holdsMaker(env, declarator['init'])
      );
    }) === true
  );
}

function takesFollowed(env: ObservableEnv, call: NodeRecord | undefined): boolean {
  return nodesOf(call?.['arguments']).some((argument) => isFollowed(env, argument));
}

function isValueLast(env: ObservableEnv, call: NodeRecord): boolean {
  return nodesOf(call['arguments']).length === 1 && !FIRST_ONLY.has(memberOf(env, call) ?? '');
}

function isOwned(env: ObservableEnv, call: NodeRecord): boolean {
  if (takesFollowed(env, call)) return true;
  const outer = parentOf(call);
  if (isValueLast(env, call) && takesFollowed(env, outer)) return true;
  const pipe = outer?.['callee'];
  return isRecord(pipe) && isFollowed(env, pipe['object']);
}

function makerValue(env: ObservableEnv, call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  return isCallOf(env, parent, 'Effect', 'runSync') ? parent : awaitedUseOf(env, call)?.awaited;
}

function heldBy(value: NodeRecord, call: NodeRecord): Held | undefined {
  const declared = onlyDeclaration(value);
  if (declared?.statement['kind'] !== 'const') return undefined;
  const name = nameOf(declared.id);
  return name === undefined || isRecord(declared.id['typeAnnotation'])
    ? undefined
    : { name, topicName: '', ...declared, value, call };
}

function valueType(
  env: ObservableEnv,
  call: NodeRecord,
  initial: NodeRecord,
): Pick<ValueType, 'isUnion' | 'mayBeUndefined' | 'isOption'> {
  const argument = typeArgumentOf(call);
  const typed = env.valueTypeOf(argument ?? initial);
  const isUnion = argument?.['type'] === 'TSUnionType';
  const parts = isUnion ? nodesOf(argument['types']) : [argument];
  return {
    isUnion: isUnion || typed?.isUnion === true,
    mayBeUndefined:
      parts.some((part) => UNDEFINED_TYPES.has(String(part?.['type']))) ||
      isWrittenUndefined(initial) ||
      typed?.mayBeUndefined === true,
    isOption: typed?.isOption === true,
  };
}

function referencesOf(env: ObservableEnv, held: Held): readonly unknown[] {
  const variable = visibleVariable(scopeAt(env.sourceCode, held.id), held.name);
  return (variable?.references ?? [])
    .map((reference): unknown => reference.identifier)
    .filter((identifier) => !sameNode(identifier, held.id));
}

interface TopicImport {
  readonly local: string;
  readonly edits: readonly GateEdit[];
}

function topicImport(env: ObservableEnv, call: NodeRecord): TopicImport | string {
  const known = emittedNameAt(env.sourceCode, 'topic', call, call);
  if (known === undefined) return 'the name `topic` is hidden';
  if (declaredNames(env.sourceCode).has(known)) return { local: known, edits: [] };
  const local = freshName(env.sourceCode, (attempt) => {
    if (attempt === 0) return 'topic';
    return attempt === 1 ? 'topicOp' : `topicOp${String(attempt)}`;
  });
  const edit = syncImportEdit(env, 'topic', local);
  return edit === undefined ? NO_IMPORT : { local, edits: [edit] };
}

function overlaps(edits: readonly GateEdit[]): boolean {
  const sorted = edits.toSorted((left, right) => left.range[0] - right.range[0]);
  return sorted.some((edit, index) => {
    const next = sorted[index + 1];
    return next !== undefined && next.range[0] < edit.range[1];
  });
}

function makerPlan(env: ObservableEnv, call: NodeRecord): ObservablePlan {
  if (inGenerator(env, call)) return { kind: 'pending' };
  const manual = (name: string, reason: string): ObservablePlan => ({
    kind: 'manual',
    name,
    reason,
  });
  const value = makerValue(env, call);
  const found = value === undefined ? undefined : heldBy(value, call);
  if (found === undefined) return manual('the value', NO_CONST);
  const [initial, extra] = nodesOf(call['arguments']);
  if (initial === undefined || extra !== undefined || initial['type'] === 'SpreadElement') {
    return manual(found.name, UNDEFINED_VALUE);
  }
  const type = valueType(env, call, initial);
  if (type.isOption) return manual(found.name, OPTION_VALUE);
  if (type.mayBeUndefined) return manual(found.name, UNDEFINED_VALUE);
  if (declaredNames(env.sourceCode).has('Number')) {
    return manual(found.name, 'the name `Number` is hidden');
  }
  const topicName = freshName(env.sourceCode, (attempt) =>
    attempt === 0 ? `${found.name}Changes` : `${found.name}Changes${String(attempt + 1)}`,
  );
  return rewritePlan(env, { ...found, topicName }, initial, type.isUnion);
}

function rewritePlan(
  env: ObservableEnv,
  held: Held,
  initial: NodeRecord,
  isUnion: boolean,
): ObservablePlan {
  const identifiers = referencesOf(env, held);
  if (identifiers.some((identifier) => inGenerator(env, identifier))) return { kind: 'pending' };
  const step = referenceEdits(env, held, identifiers);
  if (step.kind === 'pending') return step;
  const manual = (reason: string): ObservablePlan => ({ kind: 'manual', name: held.name, reason });
  if (step.kind === 'refused') return manual(step.reason);
  if (isNarrowed(env, identifiers, isUnion)) return manual(NARROWED);
  const topic = topicImport(env, held.call);
  if (typeof topic === 'string') return manual(topic);
  const all = [...topic.edits, ...makerEdits(env, held, initial, topic.local), ...step.edits];
  return overlaps(all) ? manual(NESTED) : { kind: 'auto', edits: all };
}

export function planObservable(env: ObservableEnv, call: NodeRecord): ObservablePlan | undefined {
  const member = memberOf(env, call);
  if (member === undefined) return undefined;
  if (member === 'make') return makerPlan(env, call);
  if (isOwned(env, call)) return undefined;
  const name = nameOf(nodesOf(call['arguments'])[0]) ?? 'the value';
  return { kind: 'manual', name, reason: STRAY };
}
