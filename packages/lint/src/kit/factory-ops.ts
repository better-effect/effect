import type { NodeRecord } from './ast.ts';

function notImplemented(...used: readonly unknown[]): never {
  throw new Error(`not implemented (${String(used.length)} arguments)`);
}

/** True when the op built by `build` is what a factory of a factory map returns (T-1334, stub). */
export function isFactoryOpBuild(
  build: NodeRecord,
  isWireCall: (call: NodeRecord) => boolean,
): boolean {
  return notImplemented(build, isWireCall);
}
