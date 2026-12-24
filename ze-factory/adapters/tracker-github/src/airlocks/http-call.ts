import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';

export interface HTTPRequest {
  readonly url: string;
  readonly method: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | undefined;
}

export interface HTTPAnswer {
  readonly status: number;
  readonly statusText: string;
  readonly headers: readonly (readonly [string, string])[];
  readonly text: string;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const NO_ANSWER = 'the GitHub API gave no answer';

export function httpCall(send: Fetch, request: HTTPRequest): Op<HTTPAnswer, TrackerError> {
  const { url, method, headers, body } = request;
  return airlock<TrackerError>({
    classify: () =>
      new TrackerError({ message: NO_ANSWER, class: 'outage', status: undefined, write: false }),
    retryOnError: false,
  })(async (signal) => {
    const answer = await send(url, {
      method,
      headers: { ...headers },
      redirect: 'manual',
      signal,
      ...(body === undefined ? {} : { body }),
    });
    return {
      status: answer.status,
      statusText: answer.statusText,
      headers: [...answer.headers],
      text: await answer.text(),
    };
  });
}
