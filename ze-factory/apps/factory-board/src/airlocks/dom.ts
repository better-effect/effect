import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { TOKEN_KEY } from '../config.ts';
import { factoryBoardState, filterByContributor } from '../model/board.ts';
import { EMPTY_MEMORY, runPolling } from '../reader/poll.ts';
import type { ReaderMemory } from '../reader/types.ts';
import { ageText, countdownText } from '../view/html.ts';
import { renderBoard, renderTokenForm } from '../view/page.ts';
import { BoardError } from './board-error.ts';

const TICK_MS = 1000;
const VISIBLE = 'visible';

export interface BoardHandle {
  readonly finished: Promise<void>;
  readonly stop: () => void;
}

export function startBoard(host: typeof globalThis): SyncResult<BoardHandle, BoardError> {
  return airlockSync(
    () => {
      const root = host.document.getElementById('board') ?? host.document.body;
      let memory: ReaderMemory = EMPTY_MEMORY;
      let closed = false;
      let wakeUp: (() => void) | undefined;

      const tokenOf = (): string | undefined => host.localStorage.getItem(TOKEN_KEY) ?? undefined;
      const contributorOf = (): string | undefined =>
        new URLSearchParams(host.location.search).get('contributor') ?? undefined;

      const render = (): void => {
        if (tokenOf() === undefined) {
          root.innerHTML = renderTokenForm();
          return;
        }
        const now = Date.now();
        const state = filterByContributor(factoryBoardState({ ...memory, now }), contributorOf());
        root.innerHTML = renderBoard(state, memory.status, now);
        const select = root.querySelector('#contributor');
        if (select instanceof host.HTMLSelectElement) select.value = contributorOf() ?? '';
      };

      const wait = async (ms: number): Promise<void> => {
        await new Promise<void>((resolve) => {
          const timer = host.setTimeout(() => {
            wakeUp = undefined;
            resolve();
          }, ms);
          wakeUp = () => {
            host.clearTimeout(timer);
            wakeUp = undefined;
            resolve();
          };
        });
      };

      const refresh = (attribute: string, textOf: (time: number) => string): void => {
        for (const element of Array.from(root.querySelectorAll(`[${attribute}]`))) {
          element.textContent = textOf(Number(element.getAttribute(attribute)));
        }
      };

      const saveToken = (form: HTMLFormElement): void => {
        const token = new host.FormData(form).get('token');
        if (typeof token !== 'string' || token.trim() === '') return;
        host.localStorage.setItem(TOKEN_KEY, token.trim());
        render();
        wakeUp?.();
      };

      const chooseContributor = (login: string): void => {
        const url = new URL(host.location.href);
        if (login === '') url.searchParams.delete('contributor');
        else url.searchParams.set('contributor', login);
        host.history.replaceState(null, '', url);
        render();
      };

      root.addEventListener('submit', (event) => {
        event.preventDefault();
        if (event.target instanceof host.HTMLFormElement) saveToken(event.target);
      });
      root.addEventListener('click', (event) => {
        if (event.target instanceof host.HTMLElement && event.target.id === 'forget-token') {
          host.localStorage.removeItem(TOKEN_KEY);
          render();
        }
      });
      root.addEventListener('change', (event) => {
        if (event.target instanceof host.HTMLSelectElement) chooseContributor(event.target.value);
      });
      host.document.addEventListener('visibilitychange', () => {
        if (host.document.visibilityState === VISIBLE) wakeUp?.();
      });

      const ticker = host.setInterval(() => {
        const now = Date.now();
        refresh('data-until', (time) => countdownText(time, now));
        refresh('data-since', (time) => ageText(time, now));
      }, TICK_MS);

      render();
      const finished = runPolling({
        fetch: host.fetch.bind(host),
        now: () => Date.now(),
        wait,
        visible: () => host.document.visibilityState === VISIBLE,
        token: tokenOf,
        running: () => !closed,
        publish: (next) => {
          memory = next;
          render();
        },
      });
      const stop = (): void => {
        closed = true;
        host.clearInterval(ticker);
        wakeUp?.();
      };
      return { finished, stop };
    },
    (thrown) => new BoardError({ message: errorMessage(thrown) }),
  );
}
