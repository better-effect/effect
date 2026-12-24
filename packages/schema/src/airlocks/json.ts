import { panic } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import type { ParseError } from '../parse-error.ts';

export const parseJSONText: (text: unknown) => SyncResult<unknown, ParseError> = Object.freeze(
  panic.bind(undefined, new TypeError('not implemented (RED placeholder)')),
);

export const stringifyJSON: (value: unknown) => SyncResult<string, ParseError> = Object.freeze(
  panic.bind(undefined, new TypeError('not implemented (RED placeholder)')),
);
