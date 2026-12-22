import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { API_PREFIX } from '../config.ts';
import { factoryBoardState, filterByContributor } from '../model/board.ts';
import { EMPTY_MEMORY, runPolling } from '../reader/poll.ts';
import { boardStatus, delayAfter } from '../reader/policy.ts';
import type { BoardStatus, CommentStore, FetchLike, ReaderMemory } from '../reader/types.ts';
import { ageText, countdownText } from '../view/html.ts';
import { renderBoard, renderOptions, renderShell } from '../view/page.ts';
import { pullViewOf, searchWith, sortSearch } from '../view/pull-view.ts';
import { BoardError } from './board-error.ts';

const TICK_MS = 1000;
const VISIBLE = 'visible';
const SORT_PREFIX = 'sort-';
const CONTROLS: readonly string[] = Object.freeze(['contributor', 'stage', 'author']);
export const WAKE_FLOOR_MS = 5000;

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
  focus: () => void;
  querySelector: (selector: string) => unknown;
  querySelectorAll: (selector: string) => ArrayLike<HostCell>;
  addEventListener: (type: string, listener: (event: HostEvent) => void) => void;
}

export interface HostSelect extends HostNode {
  innerHTML: string;
  value: string;
}

export interface BoardHost {
  readonly document: {
    querySelector: (selector: string) => unknown;
    readonly body: HostRegion;
    readonly visibilityState: string;
    readonly activeElement: unknown;
    addEventListener: (type: string, listener: () => void) => unknown;
  };
  readonly location: {
    readonly search: string;
    readonly href: string;
    readonly origin: string;
  };
  readonly history: { replaceState: (state: null, unused: string, url: URL) => void };
  readonly Date: { now: () => number };
  readonly HTMLElement: abstract new (...args: never[]) => HostRegion;
  readonly HTMLSelectElement: abstract new (...args: never[]) => HostSelect;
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

export function startBoard(
  host: BoardHost,
  store: CommentStore,
): SyncResult<BoardHandle, BoardError> {
  return airlockSync(
    () => {
      const found = host.document.querySelector('#board');
      const root = found instanceof host.HTMLElement ? found : host.document.body;
      const now = (): number => host.Date.now();
      const shown = new Map<string, string>();
      let memory: ReaderMemory = EMPTY_MEMORY;
      let closed = false;
      let shownBadge: BoardStatus | undefined;
      let notBefore = 0;
      let wakeUp: (() => void) | undefined;

      const fill = (id: string, values: readonly string[], selected: string): void => {
        const select = root.querySelector(`#${id}`);
        if (!(select instanceof host.HTMLSelectElement)) return;
        const all = selected === '' || values.includes(selected) ? values : [...values, selected];
        const key = all.join('\n');
        if (key !== shown.get(id)) {
          select.innerHTML = renderOptions(all);
          shown.set(id, key);
        }
        select.value = selected;
      };

      const replaceData = (html: string): void => {
        const data = root.querySelector('#data');
        if (!(data instanceof host.HTMLElement)) return;
        const offsets = Array.from(data.querySelectorAll('.scroll'), (cell) => cell.scrollLeft);
        const active = host.document.activeElement;
        const focused =
          active instanceof host.HTMLElement && active.id.startsWith(SORT_PREFIX)
            ? active.id
            : undefined;
        data.innerHTML = html;
        const again = focused === undefined ? undefined : data.querySelector(`#${focused}`);
        if (again instanceof host.HTMLElement) again.focus();
        for (const [index, cell] of Array.from(data.querySelectorAll('.scroll')).entries()) {
          cell.scrollLeft = offsets[index] ?? 0;
        }
      };

      const render = (): void => {
        const time = now();
        const { search } = host.location;
        const params = new URLSearchParams(search);
        const chosen = params.get('contributor') ?? '';
        const view = pullViewOf(search);
        const { pullsTotal, ...rest } = memory;
        const total = pullsTotal === undefined ? {} : { pullsTotal };
        const all = factoryBoardState({ ...rest, ...total, now: time });
        const state = filterByContributor(all, chosen);
        const unique = (values: readonly string[]): readonly string[] =>
          [...new Set(values)].toSorted();
        fill('contributor', state.contributors, chosen);
        fill('stage', unique(all.pulls.map((pull) => pull.stage)), view.stage);
        fill('author', unique(all.pulls.map((pull) => pull.author)), view.author);
        replaceData(renderBoard(state, memory.status, time, view));
        shownBadge = boardStatus(memory.status, time);
      };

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
            const hold = closed ? 0 : notBefore - now();
            if (hold <= 0) finish();
            else arm(Math.min(hold, deadline - now()));
          };
        });
      };

      const refresh = (attribute: string, textOf: (time: number) => string): void => {
        for (const element of Array.from(root.querySelectorAll(`[${attribute}]`))) {
          element.textContent = textOf(Number(element.getAttribute(attribute)));
        }
      };

      const writeSearch = (search: string): void => {
        const url = new URL(host.location.href);
        url.search = search;
        host.history.replaceState(null, '', url);
        render();
      };

      root.innerHTML = renderShell();
      const current = runPolling({
        fetch: async (url, init) => await host.fetch(url, init),
        now,
        wait,
        visible: () => host.document.visibilityState === VISIBLE,
        running: () => !closed,
        publish: (next) => {
          if (closed) return;
          const time = now();
          memory = next;
          const limited = next.status.failure?.kind === 'limit';
          notBefore = time + (limited ? delayAfter(next, time) : WAKE_FLOOR_MS);
          render();
        },
        apiRoot: `${host.location.origin}${API_PREFIX}`,
        store,
      });

      root.addEventListener('click', (event) => {
        const { target } = event;
        if (!(target instanceof host.HTMLElement) || !target.id.startsWith(SORT_PREFIX)) return;
        const { search } = host.location;
        const next = sortSearch(search, target.id.slice(SORT_PREFIX.length));
        if (next !== search) writeSearch(next);
      });
      root.addEventListener('change', (event) => {
        const { target } = event;
        if (!(target instanceof host.HTMLSelectElement) || !CONTROLS.includes(target.id)) return;
        writeSearch(searchWith(host.location.search, target.id, target.value));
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
