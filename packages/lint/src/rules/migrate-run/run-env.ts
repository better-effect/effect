import type { Context, Fixer } from '@oxlint/plugins';
import { asNode, identifierName, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { hasPendingInnerUse } from '../../kit/ownership.ts';
import { isClockVariable, valueAt } from '../migrate-time/clock-binding.ts';
import type { FactoryEnv } from './factory-deps.ts';

export type Bindings = ReadonlyMap<string, EffectBinding>;

export interface RunState {
  bindings: Bindings;
  testFile: boolean;
  runMaps: ReadonlyMap<string, number>;
  hinted: ReadonlySet<string>;
  hintedOps: ReadonlySet<string>;
}

export interface ProvidedParts {
  readonly op: NodeRecord;
  readonly deps: NodeRecord;
}

export type ReplaceFix = (
  range: readonly [number, number],
  text: string,
) => (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']>;

export interface RunEnv {
  readonly context: Context;
  readonly state: RunState;
  readonly factoryEnv: FactoryEnv;
  readonly runName: () => string;
  readonly unwrapName: () => string;
  readonly emitted: (name: string) => string;
  readonly textOf: (node: NodeRecord) => string;
  readonly optionsTail: (options: NodeRecord | undefined) => string;
  readonly providedParts: (node: NodeRecord | undefined) => ProvidedParts | undefined;
  readonly pendingIn: (call: NodeRecord) => boolean;
  readonly runText: (call: NodeRecord) => string | undefined;
  readonly runOf: (operand: NodeRecord, options: NodeRecord | undefined) => string;
  readonly replaceFix: ReplaceFix;
}

export function argumentsOf(call: NodeRecord): readonly NodeRecord[] {
  return nodesOf(call['arguments']);
}

export function isPlainArgument(argument: NodeRecord | undefined): argument is NodeRecord {
  return argument !== undefined && argument['type'] !== 'SpreadElement';
}

export function plainPair(args: readonly NodeRecord[]): ProvidedParts | undefined {
  const [op, deps] = args;
  return args.length === 2 && isPlainArgument(op) && isPlainArgument(deps)
    ? { op, deps }
    : undefined;
}

export function emptyRunState(): RunState {
  return {
    bindings: new Map(),
    testFile: false,
    runMaps: new Map(),
    hinted: new Set(),
    hintedOps: new Set(),
  };
}

export function createRunEnv(context: Context, state: RunState): RunEnv {
  const runName = (): string => emittedName(context.sourceCode, 'run');
  const unwrapName = (): string => emittedName(context.sourceCode, 'unwrap');
  const emitted = (name: string): string => emittedName(context.sourceCode, name);
  const textOf = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));
  const optionsTail = (options: NodeRecord | undefined): string =>
    options === undefined ? '' : `, ${textOf(options)}`;
  const factoryEnv: FactoryEnv = {
    get sourceCode() {
      return context.sourceCode;
    },
    get hinted() {
      return state.hinted;
    },
  };

  const isClockName = (node: NodeRecord): boolean => {
    const name = identifierName(node);
    if (name === undefined) return false;
    const variable = valueAt(context.sourceCode, node, name);
    return variable !== undefined && isClockVariable(variable, context.sourceCode, state.bindings);
  };

  const providedParts = (node: NodeRecord | undefined): ProvidedParts | undefined => {
    if (node?.['type'] !== 'CallExpression') return undefined;
    if (!isMember(effectMemberOf(node['callee'], state.bindings), 'Effect', 'provide'))
      return undefined;
    const parts = plainPair(argumentsOf(node));
    return parts === undefined || isClockName(parts.deps) ? undefined : parts;
  };

  const pendingIn = (call: NodeRecord): boolean => {
    const provided = providedParts(argumentsOf(call)[0]);
    return provided === undefined
      ? hasPendingInnerUse(asNode(call), state.bindings)
      : hasPendingInnerUse(asNode(provided.op), state.bindings, true) ||
          hasPendingInnerUse(asNode(provided.deps), state.bindings, true);
  };

  const runText = (call: NodeRecord): string | undefined => {
    const args = argumentsOf(call);
    const [operand, options] = args;
    if (
      operand === undefined ||
      args.length > 2 ||
      args.some((argument) => argument['type'] === 'SpreadElement')
    ) {
      return undefined;
    }
    return runOf(operand, options);
  };
  const runOf = (operand: NodeRecord, options: NodeRecord | undefined): string => {
    const provided = providedParts(operand);
    const operandText = textOf(provided?.op ?? operand);
    const depsText = provided === undefined ? '{}' : textOf(provided.deps);
    return `${runName()}(${operandText}, ${depsText}${optionsTail(options)})`;
  };

  const replaceFix = (range: readonly [number, number], text: string) => (fixer: Fixer) =>
    fixer.replaceTextRange([range[0], range[1]], text);

  return {
    context,
    state,
    factoryEnv,
    runName,
    unwrapName,
    emitted,
    textOf,
    optionsTail,
    providedParts,
    pendingIn,
    runText,
    runOf,
    replaceFix,
  };
}
