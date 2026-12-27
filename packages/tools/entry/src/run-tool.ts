import { panic, runMain } from '@better-effect/kernel';
import type { MainSignal, Op, Result } from '@better-effect/kernel';

export interface ToolInput {
  readonly args: readonly string[];
  readonly cwd: string;
}

export interface ToolFailure {
  readonly name: string;
  readonly message: string;
}

export type ToolMain<E extends ToolFailure> = Op<
  unknown,
  E,
  { readonly args: readonly string[]; readonly cwd: string }
>;

export type ExitCodes<E extends ToolFailure> = Readonly<Record<E['name'], number>>;

export interface ToolOptions {
  readonly signals?: readonly MainSignal[];
  readonly report?: false;
}

export const TOOL_FAILURE_EXIT_CODE = 1;

export const TOOL_SIGNALS: readonly MainSignal[] = Object.freeze<MainSignal[]>([]);

const SMALLEST_MAPPED_CODE = 1;
const LARGEST_MAPPED_CODE = 255;
const SCRIPT_ARGUMENT_OFFSET = 2;

type CodesByName = Readonly<Record<string, number>>;

function isMappedCode(code: unknown): code is number {
  return (
    typeof code === 'number' &&
    Number.isInteger(code) &&
    code >= SMALLEST_MAPPED_CODE &&
    code <= LARGEST_MAPPED_CODE
  );
}

function checkExitCodes(exitCodes: object): void {
  for (const [name, code] of Object.entries(exitCodes)) {
    if (!isMappedCode(code)) {
      panic(
        new RangeError(
          `runTool: exit code for ${name} must be a whole number from ${String(SMALLEST_MAPPED_CODE)} to ${String(LARGEST_MAPPED_CODE)}, got ${String(code)}`,
        ),
      );
    }
  }
}

function mappedCodeOf(exitCodes: CodesByName, name: string): number | undefined {
  const code: unknown = exitCodes[name];
  return isMappedCode(code) ? code : undefined;
}

function describeDefect(defect: unknown): string {
  return defect instanceof Error ? (defect.stack ?? String(defect)) : String(defect);
}

function reportEnding(exitCodes: CodesByName, result: Result<unknown, ToolFailure>): void {
  switch (result.kind) {
    case 'ok':
    case 'aborted':
      return;
    case 'failure':
      console.error(`${result.error.name}: ${result.error.message}`);
      if (mappedCodeOf(exitCodes, result.error.name) === undefined) {
        console.error(
          `runTool: no exit code is mapped for ${result.error.name}, exiting with ${String(TOOL_FAILURE_EXIT_CODE)}`,
        );
      }
      return;
    case 'defect':
      console.error(describeDefect(result.defect));
      return;
    default:
      result satisfies never;
  }
}

export function runTool<E extends ToolFailure>(
  main: ToolMain<E>,
  exitCodes: ExitCodes<E>,
  options: ToolOptions = {},
): void {
  checkExitCodes(exitCodes);
  const deps: ToolInput = {
    args: process.argv.slice(SCRIPT_ARGUMENT_OFFSET),
    cwd: process.cwd(),
  };
  runMain(main, {
    deps,
    exitCode: (failure) => mappedCodeOf(exitCodes, failure.name) ?? TOOL_FAILURE_EXIT_CODE,
    report:
      options.report ??
      ((result) => {
        reportEnding(exitCodes, result);
      }),
    signals: options.signals ?? TOOL_SIGNALS,
  });
}
