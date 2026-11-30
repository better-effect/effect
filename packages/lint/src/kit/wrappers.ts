import type { NodeRecord } from './ast.ts';
import type { BeName } from './be-imports.ts';

/** Wrapper export names by package. */
export const DEFAULT_WRAPPERS: Readonly<Record<string, readonly string[]>> = {
  core: ['timeout', 'shield', 'provide', 'recover', 'map', 'mapError', 'tap', 'orElse'],
  schedule: ['retry', 'repeat'],
  cache: ['memo'],
  otel: ['traced'],
};

/** One wrapper call in a chain. */
export interface WrapperLink {
  readonly name: string;
  readonly call: NodeRecord;
  /** Index of the argument that holds the wrapped op. */
  readonly opArgIndex: number;
}

function notImplemented(...context: readonly unknown[]): never {
  throw new Error(`not implemented (${String(context.length)} arguments)`);
}

/** Wrapper calls from `call` inward, outermost first, following the wrapped-op argument (index 0; 1 for `traced(name, op)`). */
export function wrapperChain(
  call: NodeRecord,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): readonly WrapperLink[] {
  return notImplemented(call, names, namespaces);
}

/** Key of a chain: wrapper names and literal option texts, the wrapped op as `·`. */
export function chainKey(
  chain: readonly WrapperLink[],
  sourceCode: { readonly text: string },
): string {
  return notImplemented(chain, sourceCode);
}
