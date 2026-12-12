import { notImplemented } from '@better-effect/kernel';
import type { ApiRule } from '../lint-api.ts';

export const NO_ENUM_RULE = 'no-enum';

export const noEnumMessage = (name: string): string =>
  `is the TypeScript enum "${name}": replace it with a string literal union such as "fast" | "slow", and a const object for the names if you need them (PC-030)`;

export const noEnum: ApiRule = {
  id: NO_ENUM_RULE,
  check: notImplemented,
};
