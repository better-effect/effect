import { notImplemented } from './not-implemented.ts';
import type { NamedError } from './named-error.ts';

/**
 * Adds a trace id to the JSON form of a named error.
 * @see https://better-effect.dev/api/core/markTraceId
 */
export const markTraceId: (error: NamedError<string>, trace: string) => void = notImplemented;
