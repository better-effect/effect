import { causeOf, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

const EXIT_PASSED = 0;

interface NamedFailure {
  readonly name: string;
  readonly message: string;
}

interface ToolInput {
  readonly args: readonly string[];
  readonly cwd: string;
}

export interface ToolRun {
  readonly code: number | undefined;
  readonly failure: string;
}

async function failureOf(
  main: Op<unknown, NamedFailure, { readonly args: readonly string[]; readonly cwd: string }>,
  input: ToolInput,
): Promise<NamedFailure | undefined> {
  const result = await run(main, input);
  if (result.kind === 'ok') return undefined;
  return result.kind === 'failure' ? result.error : panic(causeOf(result));
}

export async function runToolMain(
  main: Op<unknown, NamedFailure, { readonly args: readonly string[]; readonly cwd: string }>,
  exitCodes: Readonly<Record<string, number>>,
  args: readonly string[],
  cwd: string,
): Promise<ToolRun> {
  const failure = await failureOf(main, { args, cwd });
  if (failure === undefined) return { code: EXIT_PASSED, failure: '' };
  const { name, message } = failure;
  return { code: exitCodes[name], failure: `${name}: ${message}` };
}
