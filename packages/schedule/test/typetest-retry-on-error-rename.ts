import type { Op, TimeoutLimitError } from '@better-effect/core';
import { retry } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';

interface Page {
  readonly title: string;
}
interface HttpError {
  readonly name: 'HttpError';
  readonly status: number;
}
interface RateLimitError {
  readonly name: 'RateLimitError';
}
interface DetailedHttpError extends HttpError {
  readonly detail: string;
}
// The marker, spelled structurally (core's own `Idempotent` shape) so this fixture needs no core runtime export.
interface Marker {
  readonly idempotent: true;
}

declare const load: Op<Page, HttpError | RateLimitError>;
declare const marked: Op<Page, HttpError | TimeoutLimitError> & Marker;
declare const valueOp: Op<HttpError, RateLimitError>;
declare const detailed: Op<DetailedHttpError, HttpError>;
// An intersection, because ESLint refuses the overload-literal form of the same two signatures.
declare const eitherChannel: ((subject: HttpError | RateLimitError) => boolean) &
  ((subject: Page) => boolean);

typeOnly(() => {
  // [regression AC-12] the renamed predicate over every error compiles
  retry(load, {
    times: 3,
    retryOnError: (outcome: HttpError | RateLimitError) => outcome.name.length > 0,
  });

  // [regression AC-12] the renamed predicate on a marked op that can time out compiles
  retry(marked, {
    times: 3,
    retryOnError: (outcome: HttpError | TimeoutLimitError) => outcome.name.length > 0,
  });

  // [regression AC-12 invalid] the error predicate left under retryIf is refused
  retry(load, {
    times: 3,
    // @ts-expect-error retryIf takes the value of the op
    retryIf: (outcome: HttpError | RateLimitError) => outcome.name.length > 0,
  });

  // [regression AC-12 invalid] a predicate over one error of two is refused under retryOnError
  retry(load, {
    times: 3,
    // @ts-expect-error retryOnError takes every error of the op
    retryOnError: (failure: RateLimitError) => failure.name.length > 0,
  });

  // [regression AC-12 invalid] a predicate that returns a number is refused under retryOnError
  retry(load, {
    times: 3,
    // @ts-expect-error retryOnError answers with a boolean
    retryOnError: (outcome: HttpError | RateLimitError) => outcome.name.length,
  });

  // [regression AC-12] a value predicate whose value is an error class compiles under retryIf
  retry(valueOp, { times: 3, retryIf: (value: HttpError) => value.status === 503 });

  // [regression AC-12] a predicate with one signature for each channel compiles under retryIf
  retry(load, { times: 3, retryIf: eitherChannel });

  // [regression AC-12] a predicate over a supertype of the value compiles under retryIf
  retry(detailed, { times: 3, retryIf: (value: HttpError) => value.status === 503 });
});
