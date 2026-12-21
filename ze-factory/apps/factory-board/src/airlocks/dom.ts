import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { TOKEN_KEY } from '../config.ts';
import { factoryBoardState, filterByContributor } from '../model/board.ts';
import { EMPTY_MEMORY, runPolling } from '../reader/poll.ts';
import { boardStatus, delayAfter } from '../reader/policy.ts';
import type { BoardStatus, FetchLike, ReaderMemory, ResponseLike } from '../reader/types.ts';
import { ageText, countdownText } from '../view/html.ts';
import { renderBoard, renderOptions, renderShell, renderTokenForm } from '../view/page.ts';
import { BoardError } from './board-error.ts';

const TICK_MS = 1000;
const VISIBLE = 'visible';
const UNAUTHORIZED = 401;
export const WAKE_FLOOR_MS = 5000;

const CANCELLED: ResponseLike = Object.freeze({
  status: UNAUTHORIZED,
  headers: Object.freeze({ get: (): null => null }),
  json: async (): Promise<unknown> => await Promise.resolve([]),
});

export interface HostNode {
  readonly id: string;
}

export interface HostCell {
  textContent: string | null;
  scrollLeft: number;
  getAttribute: (name: string) => string | null;
}

export interface HostEvent {
  readonly target: unknown;
  preventDefault: () => void;
}

export interface HostRegion extends HostNode {
  innerHTML: string;
  querySelector: (selector: string) => unknown;
  querySelectorAll: (selector: string) => ArrayLike<HostCell>;
  addEventListener: (type: string, listener: (event: HostEvent) => void) => void;
}

export interface HostSelect extends HostNode {
  innerHTML: string;
  value: string;
}

export interface HostForm extends HostNode {
  readonly elements: { namedItem: (name: string) => unknown };
}

export interface HostField {
  value: string;
}

export interface BoardHost {
  readonly document: {
    querySelector: (selector: string) => unknown;
    readonly body: HostRegion;
    readonly visibilityState: string;
    addEventListener: (type: string, listener: () => void) => unknown;
  };
  readonly localStorage: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
  };
  readonly location: { readonly search: string; readonly href: string };
  readonly history: { replaceState: (state: null, unused: string, url: URL) => void };
  readonly Date: { now: () => number };
  readonly HTMLElement: abstract new (...args: never[]) => HostRegion;
  readonly HTMLFormElement: abstract new (...args: never[]) => HostForm;
  readonly HTMLSelectElement: abstract new (...args: never[]) => HostSelect;
  readonly HTMLInputElement: abstract new (...args: never[]) => HostField;
  setTimeout: (run: () => void, ms: number) => number;
  clearTimeout: (id: number | undefined) => void;
  setInterval: (run: () => void, ms: number) => number;
  clearInterval: (id: number | undefined) => void;
  readonly fetch: FetchLike;
}

export interface BoardHandle {
  readonly finished: () => Promise<void>;
  readonly stop: () => void;
}

function guarded<A>(action: () => A): SyncResult<A, BoardError> {
  return airlockSync(action, (thrown) => new BoardError({ message: errorMessage(thrown) }));
}

export function startBoard(host: BoardHost): SyncResult<BoardHandle, BoardError> {
  return airlockSync(
    () => {
      const found = host.document.querySelector('#board');
      const root = found instanceof host.HTMLElement ? found : host.document.body;
      const now = (): number => host.Date.now();
      const failureText = (
        result: Exclude<SyncResult<unknown, BoardError>, { kind: 'ok' }>,
      ): string => (result.kind === 'failure' ? result.error.message : errorMessage(result.defect));
      let memory: ReaderMemory = EMPTY_MEMORY;
      let generation = 0;
      let closed = false;
      let view: 'form' | 'board' | undefined;
      let shownBadge: BoardStatus | undefined;
      let shownLogins: string | undefined;
      let problem: string | undefined;
      let lastReadAt = 0;
      let holdUntil = 0;
      let wakeUp: (() => void) | undefined;

      const tokenOf = (): string | undefined => {
        const read = guarded(() => host.localStorage.getItem(TOKEN_KEY));
        if (read.kind !== 'ok') {
          problem = failureText(read);
          return undefined;
        }
        return read.value === null || read.value.trim() === '' ? undefined : read.value;
      };
      const contributorOf = (): string =>
        new URLSearchParams(host.location.search).get('contributor') ?? '';

      const fillControls = (logins: readonly string[], selected: string): void => {
        const select = root.querySelector('#contributor');
        if (!(select instanceof host.HTMLSelectElement)) return;
        const key = logins.join('\n');
        if (key !== shownLogins) {
          select.innerHTML = renderOptions(logins);
          shownLogins = key;
        }
        select.value = selected;
      };

      const replaceData = (html: string): void => {
        const data = root.querySelector('#data');
        if (!(data instanceof host.HTMLElement)) return;
        const offsets = Array.from(data.querySelectorAll('.scroll'), (cell) => cell.scrollLeft);
        data.innerHTML = html;
        for (const [index, cell] of Array.from(data.querySelectorAll('.scroll')).entries()) {
          cell.scrollLeft = offsets[index] ?? 0;
        }
      };

      const render = (): void => {
        if (tokenOf() === undefined) {
          root.innerHTML = renderTokenForm(problem);
          view = 'form';
          shownBadge = undefined;
          return;
        }
        if (view !== 'board') {
          root.innerHTML = renderShell();
          view = 'board';
          shownLogins = undefined;
        }
        const time = now();
        const chosen = contributorOf();
        const { pullsTotal, ...rest } = memory;
        const total = pullsTotal === undefined ? {} : { pullsTotal };
        const state = filterByContributor(
          factoryBoardState({ ...rest, ...total, now: time }),
          chosen,
        );
        const known = chosen === '' || state.contributors.includes(chosen);
        fillControls(known ? state.contributors : [...state.contributors, chosen], chosen);
        replaceData(renderBoard(state, memory.status, time));
        shownBadge = boardStatus(memory.status, time);
      };

      const holdOf = (time: number): number =>
        closed ? 0 : Math.max(holdUntil, lastReadAt + WAKE_FLOOR_MS) - time;

      const wait = async (ms: number): Promise<void> => {
        await new Promise<void>((resolve) => {
          const deadline = now() + ms;
          let timer: number | undefined;
          const finish = (): void => {
            host.clearTimeout(timer);
            wakeUp = undefined;
            resolve();
          };
          const arm = (delay: number): void => {
            host.clearTimeout(timer);
            timer = host.setTimeout(finish, delay);
          };
          arm(ms);
          wakeUp = () => {
            const hold = holdOf(now());
            if (hold <= 0) finish();
            else arm(Math.min(hold, deadline - now()));
          };
        });
      };

      const poll = async (mine: number): Promise<void> => {
        await runPolling({
          fetch: async (url, init) =>
            mine === generation ? await host.fetch(url, init) : CANCELLED,
          now,
          wait: async (ms) => {
            if (mine === generation) await wait(ms);
          },
          visible: () => host.document.visibilityState === VISIBLE,
          token: tokenOf,
          running: () => !closed && mine === generation,
          publish: (next) => {
            if (mine !== generation) return;
            const time = now();
            memory = next;
            lastReadAt = time;
            holdUntil = next.status.failure?.kind === 'limit' ? time + delayAfter(next, time) : 0;
            render();
          },
        });
      };

      const refresh = (attribute: string, textOf: (time: number) => string): void => {
        for (const element of Array.from(root.querySelectorAll(`[${attribute}]`))) {
          element.textContent = textOf(Number(element.getAttribute(attribute)));
        }
      };

      const saveToken = (form: HostForm): void => {
        const field = form.elements.namedItem('token');
        const token = field instanceof host.HTMLInputElement ? field.value.trim() : '';
        if (token === '') return;
        const saved = guarded(() => {
          host.localStorage.setItem(TOKEN_KEY, token);
        });
        problem = saved.kind === 'ok' ? undefined : failureText(saved);
        render();
        wakeUp?.();
      };

      let current = poll(generation);
      const forget = (): void => {
        const removed = guarded(() => {
          host.localStorage.removeItem(TOKEN_KEY);
        });
        if (removed.kind !== 'ok') problem = failureText(removed);
        generation += 1;
        memory = EMPTY_MEMORY;
        lastReadAt = 0;
        holdUntil = 0;
        wakeUp?.();
        current = poll(generation);
        render();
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
          forget();
        }
      });
      root.addEventListener('change', (event) => {
        if (event.target instanceof host.HTMLSelectElement) chooseContributor(event.target.value);
      });
      host.document.addEventListener('visibilitychange', () => {
        if (host.document.visibilityState === VISIBLE) wakeUp?.();
      });

      const ticker = host.setInterval(() => {
        const time = now();
        refresh('data-until', (at) => countdownText(at, time));
        refresh('data-next', (at) => countdownText(Math.max(at, time), time));
        refresh('data-since', (at) => ageText(at, time));
        if (shownBadge !== undefined && shownBadge !== boardStatus(memory.status, time)) render();
      }, TICK_MS);

      render();
      const stop = (): void => {
        closed = true;
        host.clearInterval(ticker);
        wakeUp?.();
      };
      return {
        finished: async () => {
          await current;
        },
        stop,
      };
    },
    (thrown) => new BoardError({ message: errorMessage(thrown) }),
  );
}
