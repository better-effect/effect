import type { Op } from '@better-effect/core';
import { retry } from '../src/index.ts';
import type { AttemptEvent } from '../src/index.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

interface Failure {
  readonly name: 'Failure';
}

declare const work: Op<string, Failure>;

typeOnly((event: AttemptEvent<string, Failure>) => {
  expectEqual<typeof event.position.step, number>();
  switch (event.kind) {
    case 'start': {
      return event.kind;
    }
    case 'ok': {
      expectEqual<typeof event.value, string>();
      return event.kind;
    }
    case 'failure': {
      expectEqual<typeof event.error, Failure>();
      return event.kind;
    }
    case 'defect': {
      // @ts-expect-error -- a defect ends the retry, so no wait follows it
      return String(event.delay);
    }
    case 'aborted': {
      return event.kind;
    }
    default: {
      return event satisfies never;
    }
  }
});

typeOnly(() =>
  retry(work, {
    times: 1,
    onAttempt: (event) => {
      expectEqual<typeof event.position.step, number>();
      if (event.kind === 'ok') expectEqual<typeof event.value, string>();
      if (event.kind === 'failure') expectEqual<typeof event.error, Failure>();
    },
  }),
);
