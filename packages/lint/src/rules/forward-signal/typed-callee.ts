import type { Node } from '@oxlint/plugins';
import type { Type } from 'typescript';
import type { TypedServices } from '../../kit/typed.ts';
import type { SignalTarget } from './matching.ts';

const KEYS: readonly ('signal' | 'abortSignal')[] = Object.freeze(['signal', 'abortSignal']);

function acceptsAbortSignal(type: Type): boolean {
  const parts = type.isUnion() ? type.types : [type];
  return parts.some((part) => part.getSymbol()?.getName() === 'AbortSignal');
}

/**
 * Target of a call whose resolved signature ends in an options object with a `signal` or `abortSignal`
 * property of type `AbortSignal`; undefined for any other callee. Uses only `TypeChecker` calls.
 */
export function typedTarget(
  services: TypedServices,
  call: Node,
  name: string,
): SignalTarget | undefined {
  const { checker } = services;
  const tsCall = services.toTsNode(call);
  const signature = checker.getResolvedSignature(
    tsCall as Parameters<typeof checker.getResolvedSignature>[0],
  );
  if (signature === undefined) return undefined;
  const parameters = signature.getParameters();
  const last = parameters[parameters.length - 1];
  if (last === undefined) return undefined;
  const options = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(last, tsCall));
  for (const key of KEYS) {
    const property = options.getProperty(key);
    if (property === undefined) continue;
    if (acceptsAbortSignal(checker.getTypeOfSymbolAtLocation(property, tsCall))) {
      return { name, option: key, argIndex: parameters.length - 1 };
    }
  }
  return undefined;
}
