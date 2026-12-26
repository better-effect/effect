import type { Op, TimeoutLimitError } from '@better-effect/core';
import { retry } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';

interface Page {
  readonly title: string;
}
interface HTTPError {
  readonly name: 'HttpError';
  readonly status: number;
}
interface RateLimitError {
  readonly name: 'RateLimitError';
}
interface DetailedHTTPError extends HTTPError {
  readonly detail: string;
}
interface Marker {
  readonly idempotent: true;
}

declare const load: Op<Page, HTTPError | RateLimitError>;
declare const marked: Op<Page, HTTPError | TimeoutLimitError> & Marker;
declare const valueOp: Op<HTTPError, RateLimitError>;
declare const detailed: Op<DetailedHTTPError, HTTPError>;
declare const eitherChannel: ((subject: HTTPError | RateLimitError) => boolean) &
  ((subject: Page) => boolean);

typeOnly(() => [
  retry(load, {
    times: 3,
    retryOnError: (outcome: HTTPError | RateLimitError) => outcome.name.length > 0,
  }),

  retry(marked, {
    times: 3,
    retryOnError: (outcome: HTTPError | TimeoutLimitError) => outcome.name.length > 0,
  }),

  retry(load, {
    times: 3,
    // @ts-expect-error -- retryIf takes the value of the op
    retryIf: (outcome: HTTPError | RateLimitError) => outcome.name.length > 0,
  }),

  retry(load, {
    times: 3,
    // @ts-expect-error -- retryOnError takes every error of the op
    retryOnError: (failure: RateLimitError) => failure.name.length > 0,
  }),

  retry(load, {
    times: 3,
    // @ts-expect-error -- retryOnError answers with a boolean
    retryOnError: (outcome: HTTPError | RateLimitError) => outcome.name.length,
  }),

  retry(valueOp, { times: 3, retryIf: (value: HTTPError) => value.status === 503 }),

  retry(load, { times: 3, retryIf: eitherChannel }),

  retry(detailed, { times: 3, retryIf: (value: HTTPError) => value.status === 503 }),
]);
