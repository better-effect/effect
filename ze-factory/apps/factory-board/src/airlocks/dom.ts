import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { API_PREFIX } from '../config.ts';
import { factoryBoardState, filterByContributor } from '../model/board.ts';
import { EMPTY_MEMORY, runPolling } from '../reader/poll.ts';
import { boardStatus, delayAfter } from '../reader/policy.ts';
import type { BoardStatus, CommentStore, FetchLike, ReaderMemory } from '../reader/types.ts';
import { ageText, countdownText } from '../view/html.ts';
import { renderBoard, renderOptions, renderShell, renderTabs } from '../view/page.ts';
import { searchWith } from '../view/sort.ts';
import { boardViewOf, plainClick, searchAfterClick } from '../view/route.ts';
import type { BoardView } from '../view/route.ts';
import { BoardError } from './board-error.ts';

const TICK_MS = 1000;
const VISIBLE = 'visible';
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
  readonly button?: number;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
  preventDefault: () => void;
}

export interface FocusOptions {
  readonly preventScroll: boolean;
}

export interface HostRegion extends HostNode {
  innerHTML: string;
  hidden: string | boolean;
  focus: (options?: FocusOptions) => void;
  scrollIntoView: () => void;
  getAttribute: (name: string) => string | null;
  closest: (selector: string) => unknown;
  querySelector: (selector: string) => unknown;
  querySelectorAll: (selector: string) => ArrayLike<HostCell>;
  addEventListener: (type: string, listener: (event: HostEvent) => void) => void;
  removeEventListener: (type: string, listener: (event: HostEvent) => void) => void;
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
    removeEventListener: (type: string, listener: () => void) => unknown;
  };
  readonly location: {
    readonly search: string;
    readonly hash: string;
    readonly href: string;
    readonly origin: string;
  };
  readonly history: {
    replaceState: (state: null, unused: string, url: URL) => void;
    pushState: (state: null, unused: string, url: URL) => void;
  };
  readonly Date: { now: () => number };
  readonly HTMLElement: abstract new (...args: never[]) => HostRegion;
  readonly HTMLSelectElement: abstract new (...args: never[]) => HostSelect;
  setTimeout: (run: () => void, ms: number) => number;
  clearTimeout: (id: number | undefined) => void;
  setInterval: (run: () => void, ms: number) => number;
  clearInterval: (id: number | undefined) => void;
  readonly fetch: FetchLike;
  addEventListener: (type: string, listener: () => void) => unknown;
  removeEventListener: (type: string, listener: () => void) => unknown;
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
      let scrolledTo = '';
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

      const focusedID = (region: HostRegion): string | undefined => {
        const active = host.document.activeElement;
        if (!(active instanceof host.HTMLElement) || active.id === '') return undefined;
        return region.querySelector(`#${active.id}`) === active ? active.id : undefined;
      };

      const replaceRegion = (id: string, html: string): HostRegion | undefined => {
        const region = root.querySelector(`#${id}`);
        if (!(region instanceof host.HTMLElement)) return undefined;
        if (html === shown.get(id)) return region;
        shown.set(id, html);
        const offsets = Array.from(region.querySelectorAll('.scroll'), (cell) => cell.scrollLeft);
        const focused = focusedID(region);
        region.innerHTML = html;
        const again = focused === undefined ? undefined : region.querySelector(`#${focused}`);
        if (again instanceof host.HTMLElement) again.focus({ preventScroll: true });
        for (const [index, cell] of Array.from(region.querySelectorAll('.scroll')).entries()) {
          cell.scrollLeft = offsets[index] ?? 0;
        }
        return region;
      };

      const scrollToCard = (data: HostRegion | undefined, card: string): void => {
        if (card === '') scrolledTo = '';
        if (card === '' || card === scrolledTo || data === undefined) return;
        const target = data.querySelector(`#card-${card}`);
        if (!(target instanceof host.HTMLElement)) return;
        target.scrollIntoView();
        scrolledTo = card;
      };

      const showLists = (view: BoardView): void => {
        const lists = root.querySelector('#pr-lists');
        if (lists instanceof host.HTMLElement) lists.hidden = view.route.tab !== 'prs';
      };

      const render = (): void => {
        if (closed) return;
        const time = now();
        const { search, hash } = host.location;
        const chosen = new URLSearchParams(search).get('contributor') ?? '';
        const view = boardViewOf(hash, search);
        const { pullsTotal, ...rest } = memory;
        const total = pullsTotal === undefined ? {} : { pullsTotal };
        const all = factoryBoardState({ ...rest, ...total, now: time });
        const state = filterByContributor(all, chosen);
        const unique = (values: readonly string[]): readonly string[] =>
          [...new Set(values)].toSorted();
        fill('contributor', state.contributors, chosen);
        fill('stage', unique(all.pulls.map((pull) => pull.stage)), view.pulls.stage);
        fill('author', unique(all.pulls.map((pull) => pull.author)), view.pulls.author);
        showLists(view);
        replaceRegion('tabs', renderTabs(state, view.route));
        const data = replaceRegion('data', renderBoard(state, memory.status, time, view));
        scrollToCard(data, view.route.card);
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

      const writeURL = (url: URL): void => {
        host.history.replaceState(null, '', url);
        render();
      };

      const pushURL = (url: URL): void => {
        host.history.pushState(null, '', url);
        render();
      };

      const writeSearch = (search: string): void => {
        const url = new URL(host.location.href);
        url.search = search;
        writeURL(url);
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

      const runOf = (target: HostRegion): string | null => {
        if (target.closest('a') !== null) return null;
        const row = target.closest('[data-run]');
        return row instanceof host.HTMLElement ? row.getAttribute('data-run') : null;
      };

      const onClick = (event: HostEvent): void => {
        const { target } = event;
        if (!(target instanceof host.HTMLElement)) return;
        const href = target.getAttribute('href');
        if (href?.startsWith('?') === true) {
          if (!plainClick(event)) return;
          event.preventDefault();
          pushURL(new URL(href, host.location.href));
          return;
        }
        const { search } = host.location;
        const next = searchAfterClick(search, target.id, runOf(target));
        if (next !== search) writeSearch(next);
      };
      const onChange = (event: HostEvent): void => {
        const { target } = event;
        if (!(target instanceof host.HTMLSelectElement) || !CONTROLS.includes(target.id)) return;
        writeSearch(searchWith(host.location.search, target.id, target.value));
      };
      const onVisible = (): void => {
        if (host.document.visibilityState === VISIBLE) wakeUp?.();
      };
      root.addEventListener('click', onClick);
      root.addEventListener('change', onChange);
      host.addEventListener('hashchange', render);
      host.addEventListener('popstate', render);
      host.document.addEventListener('visibilitychange', onVisible);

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
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
        host.removeEventListener('hashchange', render);
        host.removeEventListener('popstate', render);
        host.document.removeEventListener('visibilitychange', onVisible);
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
