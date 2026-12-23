import { notImplemented } from '@better-effect/kernel';

export interface Plan {
  readonly listed: readonly string[];
  readonly staysGreen: readonly string[];
  readonly unparsed: readonly string[];
}

export const parsePlan: (text: string, tracked: ReadonlySet<string>) => Plan = notImplemented;
