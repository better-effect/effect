import { run, unreachable } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

const EXIT_PASSED = 0;

interface NamedFailure {
  readonly name: string;
  readonly message: string;
}

export interface ToolRun {
  readonly code: number | undefined;
  readonly failure: string;
}

export async function runToolMain(
  main: Op<unknown, NamedFailure, { readonly args: readonly string[]; readonly cwd: string }>,
  exitCodes: Readonly<Record<string, number>>,
  args: readonly string[],
  cwd: string,
): Promise<ToolRun> {
  const result = await run(main, { args, cwd });
  if (result.kind === 'ok') return { code: EXIT_PASSED, failure: '' };
  if (result.kind !== 'failure') return unreachable(`expected an exit code, got ${result.kind}`);
  const { name, message } = result.error;
  return { code: exitCodes[name], failure: `${name}: ${message}` };
}
