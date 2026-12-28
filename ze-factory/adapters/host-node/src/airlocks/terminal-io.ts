import { createInterface } from 'node:readline';
import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { PromptError } from '@better-effect/zf-model';

export interface TerminalInput extends NodeJS.ReadableStream {
  readonly isTTY?: boolean;
  readonly setRawMode?: (mode: boolean) => unknown;
}

export interface Streams {
  readonly input: TerminalInput;
  readonly output: NodeJS.WritableStream & { readonly columns?: number };
}

export interface Lines {
  readonly next: () => Promise<string | undefined>;
  readonly write: (text: string) => void;
  readonly close: () => void;
}

export function openLines(streams: Streams): Op<Lines, PromptError> {
  return airlock<PromptError>({
    classify: (thrown) => new PromptError({ message: errorMessage(thrown) }),
    retryOnError: false,
  })(() => {
    const reader = createInterface({ input: streams.input, terminal: false });
    const iterator = reader[Symbol.asyncIterator]();
    return {
      next: async () => {
        const line = await iterator.next();
        return line.done === true ? undefined : line.value;
      },
      write: (text: string) => {
        streams.output.write(text);
      },
      close: () => {
        reader.close();
      },
    };
  });
}
