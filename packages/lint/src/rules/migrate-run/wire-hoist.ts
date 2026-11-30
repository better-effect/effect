import type { SourceCode } from '@oxlint/plugins';
import type { NodeRecord } from '../../kit/ast.ts';

/** Where a wiring is written (T-1334, stub). */
export interface WiringPlan {
  readonly name: string;
  readonly anchor: number;
}

function notImplemented(...used: readonly unknown[]): never {
  throw new Error(`not implemented (${String(used.length)} arguments)`);
}

/** How many `run(op, <identifier>)` calls the program holds for each identifier (stub). */
export function countRunMaps(program: NodeRecord): ReadonlyMap<string, number> {
  return notImplemented(program);
}

/** Plan for a wiring in front of the module-level statement that holds `run` (stub). */
export function planWiring(
  sourceCode: SourceCode,
  run: NodeRecord,
  map: string,
  declarator: NodeRecord | undefined,
  uses: ReadonlyMap<string, number>,
): WiringPlan | undefined {
  return notImplemented(sourceCode, run, map, declarator, uses);
}
