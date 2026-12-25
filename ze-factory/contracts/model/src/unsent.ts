import { orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from './errors.ts';
import { attempt } from './attempt.ts';

export function isUnsent(error: unknown): boolean {
  return error instanceof TrackerError && error.refused !== undefined && error.partSent !== true;
}

export function partSentOf(error: TrackerError): TrackerError {
  if (error.refused === undefined) return error;
  const { message, status, write, retryAfterMs, refused } = error;
  return new TrackerError({
    message,
    class: error.class,
    status,
    write,
    refused,
    partSent: true,
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  });
}

export function afterSent<A>(work: Op<A, TrackerError>): Op<A, TrackerError> {
  return orElse(work, (error) =>
    op<{ errors: TrackerError }>('after-sent')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(partSentOf(error));
    }),
  );
}

export function postOnce<A>(
  comments: Op<readonly { readonly body: string }[], TrackerError>,
  post: Op<A, TrackerError>,
  body: string,
): Op<void, TrackerError> {
  return op<{ errors: TrackerError }>('post-once')(async (ctx) => {
    const read = await ctx.use(attempt(comments));
    if (read.kind === 'ok' && read.value.some((each) => each.body === body)) return;
    await ctx.use(post);
  });
}
