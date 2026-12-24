import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { PromptError } from '@better-effect/zf-model';
import { MENU_START, drawn, keysOf, menuLines, menuStep } from '../menu-keys.ts';
import type { MenuState } from '../menu-keys.ts';
import type { Streams } from './terminal-io.ts';

export const MENU_STOPPED = 'input ended';

export function runMenu(
  streams: Streams,
  question: string,
  options: readonly string[],
): Op<readonly number[], PromptError> {
  return airlock<PromptError>({
    classify: (thrown) => new PromptError({ message: errorMessage(thrown) }),
    retryOnError: false,
  })(async () => {
    const { input, output } = streams;
    const { promise, resolve, reject } = Promise.withResolvers<readonly number[]>();
    let state: MenuState = MENU_START;
    const ended = (): void => {
      reject(new PromptError({ message: MENU_STOPPED }));
    };
    const typed = (chunk: Buffer | string): void => {
      for (const key of keysOf(chunk.toString())) state = menuStep(state, key, options.length);
      output.write(drawn(menuLines(question, options, state, output.columns), true));
      if (state.end === 'done') resolve(state.picked);
      if (state.end === 'stopped') ended();
    };
    input.setRawMode?.(true);
    input.on('data', typed);
    input.on('end', ended);
    input.resume();
    output.write(drawn(menuLines(question, options, state, output.columns), false));
    try {
      return await promise;
    } finally {
      input.off('data', typed);
      input.off('end', ended);
      input.setRawMode?.(false);
      input.pause();
    }
  });
}
