import { notImplemented } from '@better-effect/kernel';
import type { MainSignal, Op } from '@better-effect/kernel';

export interface ToolInput {
  readonly args: readonly string[];
  readonly cwd: string;
}

export interface ToolFailure {
  readonly name: string;
  readonly message: string;
}

export type ToolMain<E extends ToolFailure> = Op<unknown, E, ToolInput>;

export type ExitCodes<E extends ToolFailure> = { readonly [Name in E['name']]: number };

export const TOOL_FAILURE_EXIT_CODE = 1;

export const TOOL_SIGNALS: readonly MainSignal[] = Object.freeze<MainSignal[]>([]);

export const runTool: <E extends ToolFailure>(main: ToolMain<E>, exitCodes: ExitCodes<E>) => void =
  notImplemented;
