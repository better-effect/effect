import type { Op } from '@better-effect/kernel';
import type { JSONValue } from '@better-effect/zf-model';
import { TrackerError } from '@better-effect/zf-model';
import { valueOf } from './results.ts';

export type ContractKind = 'valid' | 'invalid' | 'exceptional';

export interface ContractKnown {
  readonly issue: number;
  readonly pull: number;
  readonly freeBranch: string;
  readonly missing: number;
}

export interface ContractRig<Port> {
  readonly port: Port;
  readonly known: ContractKnown;
  readonly breakNext: (method: keyof Port & string) => void;
  readonly malformNext: (method: keyof Port & string) => void;
}

export interface ContractOutcome {
  readonly actual: JSONValue;
  readonly expected: JSONValue;
}

export interface ContractCase<Port> {
  readonly id: string;
  readonly title: string;
  readonly kind: ContractKind;
  readonly run: (rig: ContractRig<Port>) => Promise<ContractOutcome>;
}

export async function valueOfOp<A>(operation: Op<A, TrackerError>): Promise<A> {
  return valueOf(await operation({}));
}

export async function failureOfOp<A>(operation: Op<A, TrackerError>): Promise<string> {
  const result = await operation({});
  if (result.kind !== 'failure') return result.kind;
  return result.error instanceof TrackerError ? 'tracker-error' : 'other-error';
}

export function same(actual: JSONValue, expected: JSONValue): ContractOutcome {
  return { actual, expected };
}
