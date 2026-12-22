import type { WorkspaceReader } from './workspace.ts';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { API_PREFIX } from '../config.ts';
import { factoryBoardState, filterByContributor } from '../model/board.ts';
import { EMPTY_MEMORY, runPolling } from '../reader/poll.ts';
import { boardStatus, delayAfter } from '../reader/policy.ts';
import type { BoardStatus, CommentStore, FetchLike, ReaderMemory } from '../reader/types.ts';
import { ageText, countdownText } from '../view/ui.tsx';
import { searchWith } from '../view/sort.tsx';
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

export interface BoardFrame {
  readonly all: ReturnType<typeof factoryBoardState>;
  readonly state: ReturnType<typeof factoryBoardState>;
  readonly view: BoardView;
  readonly chosen: string;
  readonly scoped: boolean;
  readonly ws: ReturnType<WorkspaceReader>;
  readonly time: number;
  readonly status: ReaderMemory['status'];
}
export function startBoard(
  host: BoardHost,
  store: CommentStore,
  observe: WorkspaceReader | undefined,
  app: { paint: (frame: BoardFrame) => void; stop: () => void },
): SyncResult<BoardHandle, BoardError> {
  return airlockSync(
    () => {
      const found = host.document.querySelector('#board');
      const root = found instanceof host.HTMLElement ? found : host.document.body;
      const now = (): number => host.Date.now();
      let memory: ReaderMemory = EMPTY_MEMORY;
      let closed = false;
      let shownBadge: BoardStatus | undefined;
      let notBefore = 0;
      let scrolledTo = '';
      let wakeUp: (() => void) | undefined;

      let previousTab = '';
      const scrollToCard = (data: HostRegion | undefined, card: string): void => {
        if (card === '') scrolledTo = '';
        if (card === '' || card === scrolledTo || data === undefined) return;
        const target = data.querySelector(`#card-${card}`);
        if (!(target instanceof host.HTMLElement)) return;
        target.scrollIntoView();
        scrolledTo = card;
      };

      const clearLegacyWorker = (view: BoardView): void => {
        if (
          view.route.tab === 'picker' &&
          new URLSearchParams(host.location.search).has('worker')
        ) {
          const url = new URL(host.location.href);
          url.searchParams.delete('worker');
          host.history.replaceState(null, '', url);
        }
      };
      const render = (): void => {
        if (closed) return;
        const time = now();
        const { search, hash } = host.location;
        const chosen = new URLSearchParams(search).get('contributor') ?? '';
        const view = boardViewOf(hash, search);
        clearLegacyWorker(view);
        const { pullsTotal, ...rest } = memory;
        const total = pullsTotal === undefined ? {} : { pullsTotal };
        const all = factoryBoardState({ ...rest, ...total, now: time });
        const state = filterByContributor(all, chosen);
        const scoped = [
          'overview',
          'runners',
          'prs',
          'runs',
          'events',
          'diagnostics',
          'analytics',
          'claims',
        ].includes(view.route.tab);
        const idle = all.runners.flatMap((r) =>
          r.rows
            .filter(
              (slot) => slot.status === 'IDLE' && slot.model !== '' && slot.model !== 'unknown',
            )
            .map((slot) => ({ id: slot.agentID, model: slot.model })),
        );
        const item =
          view.route.tab === 'journey' && view.route.card.length > 0
            ? Number(view.route.card)
            : undefined;
        const ws =
          observe?.(
            render,
            ['picker', 'runners', 'director'].includes(view.route.tab) ||
              view.route.card === 'picker' ||
              item !== undefined,
            idle,
            item,
          ) ?? {};
        let data: HostRegion | undefined;
        app.paint({ all, state, chosen, view, scoped, ws, time, status: memory.status });
        const restoreScroll = () => {
          const node = root.querySelector('#data');
          if (node instanceof host.HTMLElement) data = node;
          const workflowParams = new URLSearchParams(search);
          const pageOf = () => {
            if (view.route.tab === 'how-it-works') return `guide/${view.route.card}`;
            if (view.route.tab === 'workflows') {
              const mode = ['kind', 'flow', 'node'].some((k) => workflowParams.has(k))
                ? 'live'
                : 'index';
              return `workflows/${workflowParams.get('process') ?? mode}`;
            }
            return item !== undefined ? `journey/${String(item)}` : view.route.tab;
          };
          const page = pageOf();
          if (
            previousTab.length > 0 &&
            previousTab !== page &&
            (view.route.tab !== 'runners' || view.route.card.length === 0)
          )
            root.scrollIntoView();
          previousTab = page;
          scrollToCard(data, view.route.tab === 'runners' ? view.route.card : '');
        };
        restoreScroll();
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
        const link = () => {
          const anchor = target.closest('a');
          return anchor instanceof host.HTMLElement
            ? anchor.getAttribute('href')
            : target.getAttribute('href');
        };
        const href = link();
        const internal = () => href?.startsWith('#/') === true && plainClick(event);
        if (href !== null && internal()) {
          const url = new URL(href, host.location.href);
          const current = boardViewOf(host.location.hash, host.location.search).route.tab;
          const destination = boardViewOf(url.hash, url.search).route.tab;
          const clear = () =>
            (current !== destination || destination === 'workflows') &&
            [
              'how-it-works',
              'picker',
              'workflows',
              'issues',
              'questions',
              'decisions',
              'attention',
              'journey',
            ].some((tab) => tab === current || tab === destination);
          if (clear()) {
            for (const field of [
              'detail',
              'phase',
              'process',
              'gate',
              'help',
              'skipped',
              'node',
              'flow',
              'kind',
              'type',
              'page',
              'focus',
              'show',
              'journey',
              'via',
              'moment',
            ])
              url.searchParams.delete(field);
            event.preventDefault();
            pushURL(url);
            return;
          }
        }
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
        if (!(target instanceof host.HTMLSelectElement)) return;
        if (!CONTROLS.includes(target.id)) return;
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
        app.stop();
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
