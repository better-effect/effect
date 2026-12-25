import { Agent, request } from 'node:http';
import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import { OtelReportError } from '../errors.ts';

export interface LoopbackAnswer {
  readonly status: number;
  readonly text: string;
}

const ANSWER_MAX = 65_536;

export function loopbackPost(url: string, body: string): Op<LoopbackAnswer, OtelReportError> {
  return airlock<OtelReportError>({
    classify: (thrown) =>
      new OtelReportError({ message: `no answer (${errorCode(thrown) ?? 'unknown error'})` }),
    retryOnError: false,
  })(
    async (signal) =>
      await new Promise<LoopbackAnswer>((resolve, reject) => {
        const call = request(
          url,
          {
            method: 'POST',
            agent: new Agent(),
            signal,
            headers: {
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(body),
            },
          },
          (response) => {
            let text = '';
            response.setEncoding('utf8');
            response.on('data', (chunk: string) => {
              if (text.length < ANSWER_MAX) text += chunk;
            });
            response.on('error', reject);
            response.on('end', () => {
              resolve({ status: response.statusCode ?? 0, text });
            });
          },
        );
        call.on('error', reject);
        call.end(body);
      }),
  );
}
