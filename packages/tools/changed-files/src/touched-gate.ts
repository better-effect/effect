import { notImplemented } from '@better-effect/kernel';
import type { Environment } from './pr-identity.ts';

export const BASE_FLAG = '--base';

export interface Placed {
  readonly file: string;
}

export interface Split<Finding extends Placed> {
  readonly warnings: readonly Finding[];
  readonly failures: readonly Finding[];
}

export const baseOf: (args: readonly string[]) => string = notImplemented;

export const splitByTouched: <Finding extends Placed>(
  findings: readonly Finding[],
  touched: ReadonlySet<string>,
) => Split<Finding> = notImplemented;

export interface GateInput<Finding extends Placed> {
  readonly label: string;
  readonly findings: readonly Finding[];
  readonly format: (finding: Finding) => string;
  readonly root: string;
  readonly base: string;
  readonly environment: Environment;
}

export const touchedGate: <Finding extends Placed>(input: GateInput<Finding>) => number =
  notImplemented;
