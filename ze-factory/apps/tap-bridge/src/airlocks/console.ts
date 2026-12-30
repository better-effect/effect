import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { BridgeError } from '../model/error.ts';

const BORDER = Object.freeze({
  classify: (thrown: unknown): BridgeError => new BridgeError({ message: errorMessage(thrown) }),
  retryOnError: false,
} as const);

export function askLine(question: string, secret: boolean): Op<string, BridgeError> {
  return airlock(BORDER)(async (signal) => {
    if (!stdin.isTTY) {
      return Promise.reject(
        new BridgeError({
          message: `this command must ask you something, and it has no terminal. Open a terminal window and run it there. It wanted to ask: ${question.trim()}`,
        }),
      );
    }
    const silent = new Writable({
      write: (_chunk, _encoding, callback) => {
        callback();
      },
    });
    if (secret) stdout.write(question);
    const reader = createInterface({
      input: stdin,
      output: secret ? silent : stdout,
      terminal: true,
    });
    try {
      const answer = await reader.question(question, { signal });
      return answer.trim();
    } finally {
      reader.close();
      if (secret) stdout.write('\n');
    }
  });
}
