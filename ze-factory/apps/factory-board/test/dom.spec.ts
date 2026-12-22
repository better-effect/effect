import { panic, yieldNow } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { POLL_MS, STALE_MS } from '../src/config.ts';
import { startBoard } from './host.ts';
import { WAKE_FLOOR_MS } from '../src/airlocks/dom.ts';
import type { BoardHost } from '../src/airlocks/dom.ts';
import type {
  BoardComment,
  CommentStore,
  FetchInit,
  ResponseLike,
  StoredBoard,
} from '../src/index.ts';

const START = Date.parse('2026-12-21T18:52:00Z');
const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const ORIGIN = 'http://127.0.0.1:4180';
const API_ROOT = `${ORIGIN}/api`;
const START_AT = '2026-12-21T15:25:53Z';
const GITHUB = 'https://github.com/better-effect/effect';
const FLUSHES = 3;
const HIDDEN_MS = 100;

async function flush(): Promise<void> {
  for (let turn = 0; turn < FLUSHES; turn += 1) {
    await yieldNow();
  }
}

interface Timer {
  at: number;
  readonly every: number | undefined;
  readonly run: () => void;
}

class Clock {
  now = START;
  #next = 0;
  readonly timers = new Map<number, Timer>();

  setTimeout = (run: () => void, ms: number): number => this.#add(run, ms, undefined);
  setInterval = (run: () => void, ms: number): number => this.#add(run, ms, ms);
  clearTimeout = (id: number | undefined): void => {
    if (id !== undefined) this.timers.delete(id);
  };
  clearInterval = (id: number | undefined): void => {
    if (id !== undefined) this.timers.delete(id);
  };

  #add(run: () => void, ms: number, every: number | undefined): number {
    this.#next += 1;
    this.timers.set(this.#next, { at: this.now + ms, every, run });
    return this.#next;
  }

  pendingTimeouts(): readonly number[] {
    return [...this.timers.values()]
      .filter((timer) => timer.every === undefined)
      .map((timer) => timer.at - this.now);
  }

  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      const due = [...this.timers.entries()]
        .filter(([, timer]) => timer.at <= end)
        .toSorted((left, right) => left[1].at - right[1].at)[0];
      if (due === undefined) break;
      const [id, timer] = due;
      this.now = timer.at;
      if (timer.every === undefined) this.timers.delete(id);
      else timer.at += timer.every;
      timer.run();
      if (timer.every === undefined) await flush();
    }
    this.now = end;
    await flush();
  }
}

class Cell {
  scrollLeft = 0;
  readonly attribute: string;
  readonly value: string;
  textContent: string;
  constructor(attribute: string, value: string, textContent: string) {
    this.attribute = attribute;
    this.value = value;
    this.textContent = textContent;
  }
  getAttribute(): string {
    return this.value;
  }
}

const BUTTON_TAG = /<(button|a|section)\s[^>]*?id="([\w-]+)"[^>]*>/g;
const RUN_ROW = /<tr data-run="([^"]*)">/g;

function decoded(text: string): string {
  return text
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&');
}

class Region {
  writes = 0;
  focuses = 0;
  hidden = false;
  scrolls: Cell[] = [];
  spans: Cell[] = [];
  buttons = new Map<string, Region>();
  rows = new Map<string, Region>();
  focusOptions: unknown[] = [];
  tag = '';
  parent: Region | undefined;
  attributes = new Map<string, string>();
  onFocus: ((region: Region) => void) | undefined;
  onScroll: ((region: Region) => void) | undefined;
  readonly id: string;
  #html = '';
  constructor(id: string) {
    this.id = id;
  }
  get innerHTML(): string {
    return this.#html;
  }
  set innerHTML(html: string) {
    this.#html = html;
    this.writes += 1;
    this.scrolls = [...html.matchAll(/class="scroll"/g)].map(() => new Cell('', '', ''));
    this.spans = [...html.matchAll(/<span (data-[a-z]+)="([^"]*)">([^<]*)<\/span>/g)].map(
      (found) => new Cell(found[1] ?? '', found[2] ?? '', found[3] ?? ''),
    );
    const rowAt = [...html.matchAll(RUN_ROW)].map((found) => {
      const row = new Region('');
      row.tag = 'tr';
      row.attributes = new Map([['data-run', decoded(found[1] ?? '')]]);
      return { at: found.index, key: decoded(found[1] ?? ''), row };
    });
    this.rows = new Map(rowAt.map((item) => [item.key, item.row]));
    this.buttons = new Map(
      [...html.matchAll(BUTTON_TAG)].map((found) => {
        const button = new Region(found[2] ?? '');
        button.tag = found[1] ?? '';
        button.parent = rowAt.findLast((item) => item.at < found.index)?.row;
        button.onFocus = this.onFocus;
        button.onScroll = this.onScroll;
        button.attributes = new Map(
          [...found[0].matchAll(/\s(href|data-run)="([^"]*)"/g)].map((attribute) => [
            attribute[1] ?? '',
            decoded(attribute[2] ?? ''),
          ]),
        );
        return [button.id, button];
      }),
    );
  }
  closest(selector: string): unknown {
    const matches = selector === 'a' ? this.tag === 'a' : this.attributes.has('data-run');
    return matches ? this : (this.parent?.closest(selector) ?? null);
  }
  focus(options?: unknown): void {
    this.focuses += 1;
    this.focusOptions.push(options);
    this.onFocus?.(this);
  }
  scrollIntoView(): void {
    this.onScroll?.(this);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  querySelector: (selector: string) => unknown = (selector) =>
    this.buttons.get(selector.slice(1)) ?? null;
  querySelectorAll(selector: string): readonly Cell[] {
    return selector === '.scroll'
      ? this.scrolls
      : this.spans.filter((span) => `[${span.attribute}]` === selector);
  }
  addEventListener: (type: string, listener: (event: HostEvent) => void) => void = () => undefined;
  removeEventListener: (type: string, listener: (event: HostEvent) => void) => void = () =>
    undefined;
}

class Select {
  assigned = '';
  options = '';
  readonly id: string;
  constructor(id: string) {
    this.id = id;
  }
  get innerHTML(): string {
    return this.options;
  }
  set innerHTML(html: string) {
    this.options = html;
  }
  get value(): string {
    const escaped = this.assigned
      .replaceAll('"', '&quot;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
    return this.options.includes(`value="${escaped}"`) ? this.assigned : '';
  }
  set value(next: string) {
    this.assigned = next;
  }
}

const TAGS = Object.freeze({ cell: 'td', button: 'button', link: 'a' });
const SELECT_IDS = ['contributor', 'stage', 'author'];

interface HostEvent {
  readonly target: unknown;
  readonly button?: number;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
  readonly preventDefault: () => void;
}

interface Modifiers {
  readonly button?: number;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
}

class Board extends Region {
  data: Region | undefined;
  tabs: Region | undefined;
  prLists: Region | undefined;
  selects = new Map<string, Select>();
  readonly listeners = new Map<string, ((event: HostEvent) => void)[]>();
  constructor() {
    super('board');
  }
  get select(): Select | undefined {
    return this.selects.get('contributor');
  }
  override get innerHTML(): string {
    return super.innerHTML;
  }
  override set innerHTML(html: string) {
    super.innerHTML = html;
    this.data = html.includes('id="data"') ? new Region('data') : undefined;
    this.tabs = html.includes('id="tabs"') ? new Region('tabs') : undefined;
    this.prLists = html.includes('id="pr-lists"') ? new Region('pr-lists') : undefined;
    for (const region of [this.data, this.tabs]) {
      if (region === undefined) continue;
      region.onFocus = this.onFocus;
      region.onScroll = this.onScroll;
    }
    this.selects = new Map(
      SELECT_IDS.filter((id) => html.includes(`id="${id}"`)).map((id) => [id, new Select(id)]),
    );
  }
  override querySelector = (selector: string): unknown => {
    if (selector === '#data') return this.data ?? null;
    if (selector === '#tabs') return this.tabs ?? null;
    if (selector === '#pr-lists') return this.prLists ?? null;
    return this.selects.get(selector.slice(1)) ?? null;
  };
  override querySelectorAll(selector: string): readonly Cell[] {
    return this.data?.querySelectorAll(selector) ?? [];
  }
  override addEventListener = (type: string, listener: (event: HostEvent) => void): void => {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  };
  override removeEventListener = (type: string, listener: (event: HostEvent) => void): void => {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((known) => known !== listener),
    );
  };
  listenerCount(): number {
    return [...this.listeners.values()].flat().length;
  }
  dispatch(type: string, target: unknown, modifiers: Modifiers = {}): boolean {
    let prevented = false;
    for (const listener of this.listeners.get(type) ?? []) {
      listener({
        ...modifiers,
        target,
        preventDefault: () => {
          prevented = true;
        },
      });
    }
    return prevented;
  }
  text(): string {
    return `${this.innerHTML}${this.data?.innerHTML ?? ''}`;
  }
}

interface Call {
  readonly at: number;
  readonly raw: string;
  readonly url: string;
  readonly auth: string | undefined;
  readonly conditional: boolean;
  readonly redirect: string;
}

type Mode = 'ok' | '403' | '401';

function reply(value: unknown): () => Promise<unknown> {
  return async () => await Promise.resolve(value);
}

function headersOf(values: Readonly<Record<string, string>>): ResponseLike['headers'] {
  return { get: (name) => values[name.toLowerCase()] ?? null };
}

function comment(id: number, issue: number, user: string, body: string, at: string): unknown {
  return {
    id,
    issue_url: `https://api.github.com/repos/better-effect/effect/issues/${String(issue)}`,
    html_url: `${GITHUB}/issues/${String(issue)}#issuecomment-${String(id)}`,
    user: { login: user },
    body,
    created_at: at,
    updated_at: at,
  };
}

function stored(id: number, issue: number, author: string, body: string, at: string): BoardComment {
  return {
    id,
    issue,
    author,
    createdAt: at,
    updatedAt: at,
    url: `${GITHUB}/issues/${String(issue)}#issuecomment-${String(id)}`,
    body,
  };
}

const START_LINE = `CONTRIBUTE START ${START_AT} start=valorkin/mac@20261221T152551Z login=valorkin machine=mac prefix=hd slots=hd-worker-1:codex:gpt-6-luna`;
const CLAIM_LINE =
  'CLAIM stage=red worker=valorkin/mac/hd-worker-1 model=gpt-6-luna lease-until=2026-12-21T19:21:48Z step=in-red head=none run=valorkin/mac/hd-worker-1@20261221T173253Z';
const COMMENTS = [
  comment(9001, 3050, 'valorkin', START_LINE, START_AT),
  comment(9002, 384, 'valorkin', CLAIM_LINE, '2026-12-21T18:51:00Z'),
  comment(
    9003,
    300,
    'vik<img src=x onerror=alert(1)>',
    'CLAIM stage=red worker=vl-luna-5 model=gpt-6-luna lease-until=2026-12-21T19:20:00Z step=in-red head=none run=vl-luna-5@20261221T173253Z',
    '2026-12-21T18:50:00Z',
  ),
];
const STORED: readonly BoardComment[] = [
  stored(9001, 3050, 'valorkin', START_LINE, START_AT),
  stored(9002, 384, 'valorkin', CLAIM_LINE, '2026-12-21T18:51:00Z'),
];

function pullOf(number: number, author: string, stage: string, updatedAt: string): unknown {
  return {
    number,
    title: `pull ${String(number)}`,
    url: `${GITHUB}/pull/${String(number)}`,
    isDraft: false,
    updatedAt,
    body: `Closes #${String(number + 1000)}`,
    headRefOid: 'abc',
    author: { login: author },
    labels: { nodes: [] },
    closingIssuesReferences: {
      nodes: [
        {
          number: number + 1000,
          title: `issue ${String(number + 1000)}`,
          labels: { nodes: [{ name: `stage:${stage}` }] },
        },
      ],
    },
    commits: { nodes: [] },
  };
}

const PULLS = [
  pullOf(3610, 'valorkin', 'green', '2026-12-21T18:48:00Z'),
  pullOf(3611, 'viktoriialurie', 'red', '2026-12-21T18:40:00Z'),
];

interface FakeStore {
  loaded: readonly BoardComment[];
  times: Pick<StoredBoard, 'lastFullAt' | 'lastOkAt'>;
  readonly saves: (readonly BoardComment[])[];
  readonly commentStore: CommentStore;
}

function makeStore(): FakeStore {
  const saves: (readonly BoardComment[])[] = [];
  const fake: FakeStore = {
    loaded: [],
    times: { lastFullAt: START, lastOkAt: START - 3 * MINUTE_MS },
    saves,
    commentStore: {
      load: async () => await Promise.resolve({ comments: fake.loaded, ...fake.times }),
      save: async (board) => {
        saves.push(board.comments);
        await Promise.resolve();
      },
    },
  };
  return fake;
}

interface Kit {
  readonly host: BoardHost;
  readonly board: Board;
  readonly clock: Clock;
  readonly store: FakeStore;
  readonly calls: Call[];
  readonly net: { mode: Mode; resetAt: number; hang: Promise<void> | undefined };
  readonly document: {
    visibilityState: string;
    active: Region | undefined;
    listeners: (() => void)[];
  };
  readonly location: { search: string; hash: string; href: string; origin: string };
  readonly scrolled: string[];
  readonly windowListeners: Map<string, (() => void)[]>;
  readonly pushes: string[];
  readonly click: (id: string) => void;
  readonly clickShown: (id: string, modifiers?: Modifiers) => boolean;
  readonly clickRow: (key: string, part: 'cell' | 'button' | 'link', id?: string) => boolean;
  readonly back: (search: string, hash: string) => void;
  readonly navigate: (hash: string) => void;
  readonly open: (hash: string) => void;
  readonly focus: (id: string) => void;
  readonly choose: (id: string, value: string) => void;
  readonly toggle: () => Promise<void>;
  readonly reads: () => number;
}

function makeKit(): Kit {
  const clock = new Clock();
  const board = new Board();
  const store = makeStore();
  const calls: Call[] = [];
  const net: Kit['net'] = { mode: 'ok', resetAt: 0, hang: undefined };
  const document: Kit['document'] = {
    visibilityState: 'visible',
    active: undefined,
    listeners: [],
  };
  const scrolled: string[] = [];
  const windowListeners = new Map<string, (() => void)[]>();
  const pushes: string[] = [];
  board.onFocus = (region) => {
    document.active = region;
  };
  board.onScroll = (region) => {
    scrolled.push(region.id);
  };
  const location = { search: '', hash: '', href: `${ORIGIN}/`, origin: ORIGIN };
  const fetch = async (url: string, init: FetchInit): Promise<ResponseLike> => {
    const conditional = init.headers['If-None-Match'] !== undefined;
    calls.push({
      at: clock.now,
      raw: url,
      url: url.replace(API_ROOT, ''),
      auth: init.headers['Authorization'],
      conditional,
      redirect: init.redirect,
    });
    await net.hang;
    const base = { 'x-ratelimit-remaining': '4711', 'x-ratelimit-limit': '5000' };
    if (net.mode === '401') return { status: 401, headers: headersOf(base), json: reply({}) };
    if (net.mode === '403') {
      const reset = {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(net.resetAt / SECOND_MS),
      };
      return { status: 403, headers: headersOf({ ...base, ...reset }), json: reply({}) };
    }
    if (url.endsWith('/graphql')) {
      const repository = {
        pullRequests: { totalCount: 39, nodes: PULLS },
        sweepLog: { nodes: [{ number: 3050 }] },
      };
      const answer = { data: { repository, waiting: { issueCount: 4 } } };
      return { status: 200, headers: headersOf(base), json: reply(answer) };
    }
    if (conditional) return { status: 304, headers: headersOf(base), json: reply([]) };
    const found = url.includes('/issues/3050/') ? [COMMENTS[0]] : COMMENTS;
    return { status: 200, headers: headersOf({ ...base, etag: '"e1"' }), json: reply(found) };
  };
  const host: BoardHost = {
    document: {
      querySelector: (selector) => (selector === '#board' ? board : null),
      body: board,
      get visibilityState() {
        return document.visibilityState;
      },
      get activeElement() {
        return document.active ?? null;
      },
      addEventListener: (_type, listener) => document.listeners.push(listener),
      removeEventListener: (_type, listener) => {
        document.listeners = document.listeners.filter((known) => known !== listener);
      },
    },
    location,
    history: {
      replaceState: (_state, _unused, url) => {
        location.href = url.href;
        location.search = url.search;
        location.hash = url.hash;
      },
      pushState: (_state, _unused, url) => {
        pushes.push(url.href);
        location.href = url.href;
        location.search = url.search;
        location.hash = url.hash;
      },
    },
    addEventListener: (type, listener) =>
      windowListeners.set(type, [...(windowListeners.get(type) ?? []), listener]),
    removeEventListener: (type, listener) =>
      windowListeners.set(
        type,
        (windowListeners.get(type) ?? []).filter((known) => known !== listener),
      ),
    Date: { now: () => clock.now },
    HTMLElement: Region,
    HTMLSelectElement: Select,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    fetch,
  };
  return {
    host,
    board,
    clock,
    store,
    calls,
    net,
    document,
    location,
    scrolled,
    windowListeners,
    pushes,
    click: (id) => {
      board.dispatch('click', new Region(id));
    },
    clickShown: (id, modifiers) =>
      board.dispatch(
        'click',
        board.data?.buttons.get(id) ?? board.tabs?.buttons.get(id) ?? new Region(id),
        modifiers,
      ),
    clickRow: (key, part, id = '') => {
      const row = board.data?.rows.get(key);
      if (row === undefined) return false;
      const target = new Region(part === 'button' ? id : '');
      target.tag = TAGS[part];
      target.parent = row;
      return board.dispatch('click', target);
    },
    back: (search, hash) => {
      location.search = search;
      location.hash = hash;
      location.href = `${ORIGIN}/${search}${hash}`;
      for (const listener of windowListeners.get('popstate') ?? []) listener();
    },
    navigate: (hash) => {
      location.hash = hash;
      location.href = `${ORIGIN}/${location.search}${hash}`;
      for (const listener of windowListeners.get('hashchange') ?? []) listener();
    },
    open: (hash) => {
      location.hash = hash;
      location.href = `${ORIGIN}/${location.search}${hash}`;
    },
    focus: (id) => {
      document.active = board.data?.buttons.get(id) ?? board.tabs?.buttons.get(id);
    },
    choose: (id, value) => {
      const select = board.selects.get(id);
      if (select === undefined) return;
      select.value = value;
      board.dispatch('change', select);
    },
    toggle: async () => {
      document.visibilityState = 'hidden';
      for (const listener of document.listeners) listener();
      await clock.advance(HIDDEN_MS);
      document.visibilityState = 'visible';
      for (const listener of document.listeners) listener();
      await flush();
    },
    reads: () => calls.filter((call) => call.url.endsWith('/graphql')).length,
  };
}

async function started(kit: Kit): Promise<void> {
  const result = startBoard(kit.host, kit.store.commentStore);
  expect(result.kind).toBe('ok');
  await flush();
}

function optionsOf(kit: Kit, id: string): string {
  return kit.board.selects.get(id)?.options ?? '';
}

function valueOf(kit: Kit, id: string): string {
  return kit.board.selects.get(id)?.value ?? '';
}

function dataOf(kit: Kit): string {
  return kit.board.data?.innerHTML ?? '';
}

function orderOf(html: string, ...needles: readonly string[]): readonly number[] {
  return needles.map((needle) => html.indexOf(needle));
}

describe('factory board page wiring: unit tests generated from this BDD description: Given a stub host with a document root, a location with an origin, timers that the test controls, a fetch of the own server of the board, a fake comment store and a visibility state, When the board starts, a column head is clicked, a list is changed, the tab is hidden and shown, and the clock runs, Then the shell shows three lists and no token form, and every read goes to the own address under /api with no Authorization header and redirect error (DOM-01); the stored comments show before any fetch ends, the first read is a delta and the store is saved after it (DOM-02); a hidden tab does not read and a wake reads (DOM-03); a click on a column head sorts the pull requests, a second click reverses, the sort stays over a re-render, and a click on another id changes nothing (DOM-04); a wake never starts a read before the limit reset or inside the floor after a read (DOM-05); the status badge follows the clock between reads (DOM-06); a publish keeps the controls, the lists and the scroll positions, and there is no forget button (DOM-07); a failing start shows its message (DOM-08); the stage list and the author list write the address next to the contributor and filter the rows, and choosing all removes the key (DOM-09); an unknown stage from the address is an escaped option with no rows (DOM-12); an unknown contributor is added as an option (DOM-10); stop ends the polling (DOM-11); a sort button that had the focus gets it back after a click and after a render of the clock, and no other element gets it (DOM-13); with no hash only the Overview shows, its tab is current and the PR lists are hidden (DOM-14); a hash change shows the tab with the contributor of the address kept (DOM-15); a direct address shows the PR lists on the PRs tab only and an unknown hash shows the Overview (DOM-16); a read keeps the tab, shows the new findings and the count, and gives the focus of the tab link back with no write of the shell (DOM-17); a click on a run opens its markers, the address keeps it over a read and a second click closes it (DOM-18); a click on a run sort head writes runsort, keeps the other keys and keeps the focus (DOM-19); a click on a stage link of the Overview filters the PRs with no reload and shows the PRs tab, and a tab link is left to the browser (DOM-20); an address with a runner card scrolls to it once, a read does not scroll again, and a hostile card does not throw (DOM-21); the counts of the tab labels follow the contributor (DOM-22); every element with an id in the data region or the tab row gets the focus back by its id with no scroll after a read (DOM-23); a click on a run row, its cell or its button opens the markers and a click on a link in the row changes nothing (DOM-24); a click on a stage link adds a history entry, Back shows the Overview again, and a click with meta, ctrl, shift or another button is left to the browser (DOM-25); stop removes the listeners that start added and a render after it does nothing (DOM-26); after a reload the PRs have no count, unknown and one line that the PR findings are not read, until the first read ends (DOM-27)', () => {
  it('[DOM-01] the shell shows the contributor, stage and author lists, the UTC note and no token form, no password field and no forget button, and the board reads at once from its own address under /api with no Authorization header, redirect error, the head count from the total of the read and an escaped author (valid)', async () => {
    const kit = makeKit();
    await started(kit);
    const shell = kit.board.innerHTML;
    for (const id of ['contributor', 'stage', 'author']) {
      expect(shell).toContain(`<select id="${id}">`);
    }
    expect(shell).toContain('Times in UTC');
    expect(shell).not.toContain('token-form');
    expect(shell).not.toContain('password');
    expect(shell).not.toContain('forget-token');
    expect(kit.reads()).toBe(1);
    expect(kit.calls.length).toBeGreaterThan(1);
    for (const call of kit.calls) {
      expect(call.raw.startsWith(`${API_ROOT}/`)).toBe(true);
      expect(call.auth).toBeUndefined();
      expect(call.redirect).toBe('error');
    }
    const html = kit.board.text();
    expect(html).toContain('open PRs 39');
    expect(html).toContain('valorkin / mac');
    expect(html).toContain('vik&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
    expect(kit.store.saves).toHaveLength(1);
  });

  it('[DOM-02] stored comments show in the data region before any fetch ends, the first read after the release is a delta with no sweep log read and the store is saved once with the merged comments (valid)', async () => {
    const kit = makeKit();
    kit.store.loaded = STORED;
    let release: () => void = () => undefined;
    kit.net.hang = new Promise<void>((resolve) => {
      release = resolve;
    });
    await started(kit);
    expect(kit.board.data?.innerHTML).toContain('valorkin / mac');
    expect(kit.board.data?.innerHTML).toContain('open PRs unknown');
    expect(kit.board.data?.innerHTML).toContain(
      `read <span data-since="${String(START - 3 * MINUTE_MS)}">3 min</span> ago`,
    );
    expect(kit.board.data?.innerHTML).not.toContain('no read yet');
    expect(kit.board.data?.innerHTML).not.toContain('ERROR');
    expect(kit.store.saves).toHaveLength(0);
    expect(kit.calls.length).toBeGreaterThan(0);
    release();
    kit.net.hang = undefined;
    await flush();
    expect(kit.calls.filter((call) => call.url.includes('/issues/3050/'))).toHaveLength(0);
    expect(kit.reads()).toBe(1);
    expect(kit.store.saves).toHaveLength(1);
    expect(kit.store.saves.at(0)?.map((item) => item.id)).toStrictEqual([9001, 9003, 9002]);
    expect(kit.board.data?.innerHTML).toContain('open PRs 39');
  });

  it('[DOM-03] a hidden tab sends no fetch in five minutes and a wake reads at once (valid)', async () => {
    const kit = makeKit();
    kit.document.visibilityState = 'hidden';
    await started(kit);
    await kit.clock.advance(5 * MINUTE_MS);
    expect(kit.calls).toEqual([]);
    kit.document.visibilityState = 'visible';
    for (const listener of kit.document.listeners) listener();
    await flush();
    expect(kit.reads()).toBe(1);
  });

  it('[DOM-04] a click on a column head writes the sort to the address and reorders the rows, a second click writes order desc, the arrow and the order stay after a re-render, and a click on an unknown head or on another id changes nothing (valid and invalid)', async () => {
    const kit = makeKit();
    kit.open('#/prs');
    await started(kit);
    const rows = (): readonly number[] =>
      orderOf(kit.board.data?.innerHTML ?? '', '#3610</a>', '#3611</a>');
    const [first, second] = rows();
    expect(first).toBeLessThan(second ?? 0);
    expect(kit.board.data?.innerHTML).not.toContain('▲');
    expect(kit.board.data?.innerHTML).not.toContain('▼');
    kit.click('sort-updated');
    expect(kit.location.search).toBe('?sort=updated');
    const [early, late] = rows();
    expect(early).toBeGreaterThan(late ?? 0);
    expect(kit.board.data?.innerHTML).toContain('id="sort-updated"');
    expect(kit.board.data?.innerHTML).toContain('updated ▲</button>');
    kit.click('sort-updated');
    expect(kit.location.search).toBe('?sort=updated&order=desc');
    expect(kit.board.data?.innerHTML).toContain('updated ▼</button>');
    const [again, later] = rows();
    expect(again).toBeLessThan(later ?? 0);
    await kit.clock.advance(POLL_MS);
    expect(kit.board.data?.innerHTML).toContain('updated ▼</button>');
    expect(kit.location.search).toBe('?sort=updated&order=desc');
    kit.click('sort-bogus');
    kit.click('forget-token');
    kit.click('data');
    kit.click('');
    expect(kit.location.search).toBe('?sort=updated&order=desc');
    kit.click('sort-updated');
    expect(kit.location.search).toBe('?sort=updated');
  });

  it('[DOM-05] a wake during a limit wait starts no read before the reset, and quick wakes inside the floor give one read at the end of the floor (invalid and exceptional)', async () => {
    const kit = makeKit();
    await started(kit);
    await kit.clock.advance(POLL_MS);
    kit.net.mode = '403';
    kit.net.resetAt = kit.clock.now + 40 * MINUTE_MS;
    await kit.clock.advance(POLL_MS);
    const limited = kit.reads();
    const resetAt = kit.net.resetAt;
    for (let cycle = 0; cycle < 3; cycle += 1) await kit.toggle();
    await kit.clock.advance(10 * MINUTE_MS);
    await kit.toggle();
    expect(kit.reads()).toBe(limited);
    kit.net.mode = 'ok';
    await kit.clock.advance(resetAt - kit.clock.now - SECOND_MS);
    expect(kit.reads()).toBe(limited);
    await kit.clock.advance(2 * SECOND_MS);
    expect(kit.reads()).toBe(limited + 1);
    const before = kit.reads();
    for (let cycle = 0; cycle < 5; cycle += 1) await kit.toggle();
    await kit.clock.advance(WAKE_FLOOR_MS);
    expect(kit.reads()).toBe(before + 1);
    expect(WAKE_FLOOR_MS).toBeLessThan(POLL_MS);
  });

  it('[DOM-06] the badge turns from LIVE to STALE between reads with no wake and no new read, and the cause line stays (valid)', async () => {
    const kit = makeKit();
    await started(kit);
    await kit.clock.advance(POLL_MS);
    kit.net.mode = '403';
    kit.net.resetAt = kit.clock.now + 60 * MINUTE_MS;
    await kit.clock.advance(POLL_MS);
    const head = (): string => kit.board.data?.innerHTML ?? '';
    expect(head()).toContain('status live');
    expect(head()).toContain('403 limit');
    const read = kit.reads();
    await kit.clock.advance(STALE_MS + 2 * SECOND_MS);
    expect(head()).toContain('status stale');
    expect(head()).not.toContain('status live');
    expect(kit.reads()).toBe(read);
  });

  it('[DOM-07] a publish keeps the shell, the three lists and the scroll positions and replaces only the data region, and the shell has no forget button (valid)', async () => {
    const kit = makeKit();
    kit.open('#/runners');
    await started(kit);
    const lists = SELECT_IDS.map((id) => kit.board.selects.get(id));
    const shellWrites = kit.board.writes;
    for (const list of lists) expect(list).toBeDefined();
    expect(kit.board.innerHTML).not.toContain('forget-token');
    expect(kit.board.innerHTML).toContain('Times in UTC');
    const firstData = kit.board.data;
    const firstWrites = firstData?.writes ?? 0;
    const scroll = firstData?.scrolls[0];
    expect(scroll).toBeDefined();
    if (scroll !== undefined) scroll.scrollLeft = 120;
    await kit.clock.advance(POLL_MS);
    expect(SELECT_IDS.map((id) => kit.board.selects.get(id))).toStrictEqual(lists);
    expect(kit.board.writes).toBe(shellWrites);
    expect(kit.board.data).toBe(firstData);
    expect(firstData?.writes).toBeGreaterThan(firstWrites);
    expect(firstData?.scrolls[0]?.scrollLeft).toBe(120);
  });

  it('[DOM-08] a start whose document lookup throws gives a failure with its message and no blank page (exceptional)', () => {
    const broken = makeKit();
    const result = startBoard(
      {
        ...broken.host,
        document: {
          ...broken.host.document,
          querySelector: () => {
            panic(new TypeError('no document'));
          },
        },
      },
      broken.store.commentStore,
    );
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.message : '').toBe('no document');
  });

  it('[DOM-09] choosing a stage and then an author writes both to the address and filters the rows, choosing the contributor keeps them, and choosing all removes the key (valid)', async () => {
    const kit = makeKit();
    kit.open('#/prs');
    await started(kit);
    expect(optionsOf(kit, 'stage')).toContain('value="green"');
    expect(optionsOf(kit, 'stage')).toContain('value="red"');
    expect(optionsOf(kit, 'author')).toContain('value="valorkin"');
    expect(optionsOf(kit, 'author')).toContain('value="viktoriialurie"');
    kit.choose('stage', 'green');
    expect(kit.location.search).toBe('?stage=green');
    expect(dataOf(kit)).toContain('#3610</a>');
    expect(dataOf(kit)).not.toContain('#3611</a>');
    kit.choose('author', 'valorkin');
    expect(kit.location.search).toBe('?stage=green&author=valorkin');
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (1)</h2>');
    kit.choose('stage', '');
    expect(kit.location.search).toBe('?author=valorkin');
    kit.choose('contributor', 'viktoriialurie');
    expect(kit.location.search).toBe('?author=valorkin&contributor=viktoriialurie');
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (0)</h2>');
    await kit.clock.advance(POLL_MS);
    expect(kit.location.search).toBe('?author=valorkin&contributor=viktoriialurie');
    expect(valueOf(kit, 'author')).toBe('valorkin');
    kit.choose('contributor', '');
    kit.choose('author', '');
    expect(kit.location.search).toBe('');
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (2)</h2>');
  });

  it('[DOM-12] an unknown stage from the address is an escaped option that is selected and gives no rows, and no markup of it reaches the page (invalid and exceptional)', async () => {
    const kit = makeKit();
    kit.location.search = '?stage=%3Cb%3E';
    kit.open('#/prs');
    await started(kit);
    expect(optionsOf(kit, 'stage')).toContain('value="&lt;b&gt;"');
    expect(optionsOf(kit, 'stage')).not.toContain('<b>');
    expect(valueOf(kit, 'stage')).toBe('<b>');
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (0)</h2>');
    expect(dataOf(kit)).not.toContain('<b>');
    await kit.clock.advance(POLL_MS);
    expect(valueOf(kit, 'stage')).toBe('<b>');
  });

  it('[DOM-10] a contributor that is not in the list is added as an escaped option and is selected, and choosing one writes the address (valid and exceptional)', async () => {
    const kit = makeKit();
    kit.location.search = '?contributor=ghost%22%3Cb%3E';
    await started(kit);
    expect(kit.board.select?.options).toContain('value="ghost&quot;&lt;b&gt;"');
    expect(kit.board.select?.options).not.toContain('<b>');
    expect(kit.board.select?.value).toBe('ghost"<b>');
    await kit.clock.advance(POLL_MS);
    expect(kit.board.select?.options).toContain('value="valorkin"');
    expect(kit.board.select?.value).toBe('ghost"<b>');
    const { select } = kit.board;
    expect(select).toBeDefined();
    if (select !== undefined) select.value = 'valorkin';
    kit.board.dispatch('change', select);
    expect(kit.location.search).toBe('?contributor=valorkin');
  });

  it('[DOM-11] stop ends the polling and the ticker, so no timer stays pending and no read is sent (valid)', async () => {
    const kit = makeKit();
    const result = startBoard(kit.host, kit.store.commentStore);
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') result.value.stop();
    await kit.clock.advance(2 * POLL_MS);
    expect(kit.calls).toEqual([]);
    expect(kit.clock.pendingTimeouts()).toEqual([]);
    expect(kit.clock.timers.size).toBe(0);
  });

  it('[DOM-13] after a click on a column head and after the render of the clock the focus returns to the same sort button when it had the focus before, and nothing gets the focus when another element or none had it (valid and exceptional)', async () => {
    const kit = makeKit();
    kit.open('#/prs');
    await started(kit);
    kit.click('sort-updated');
    expect(kit.document.active).toBeUndefined();
    kit.focus('sort-updated');
    const before = kit.document.active;
    expect(before?.id).toBe('sort-updated');
    kit.click('sort-updated');
    const after = kit.document.active;
    expect(after?.id).toBe('sort-updated');
    expect(after).not.toBe(before);
    expect(after?.focuses).toBe(1);
    expect(after?.focusOptions).toStrictEqual([{ preventScroll: true }]);
    expect(kit.board.data?.buttons.get('sort-updated')).toBe(after);
    await kit.clock.advance(POLL_MS);
    const later = kit.document.active;
    expect(later?.id).toBe('sort-updated');
    expect(later).not.toBe(after);
    expect(kit.board.data?.buttons.get('sort-updated')).toBe(later);
    kit.focus('sort-author');
    kit.click('sort-author');
    expect(kit.document.active?.id).toBe('sort-author');
    kit.document.active = undefined;
    await kit.clock.advance(POLL_MS);
    kit.click('sort-pr');
    expect(kit.document.active).toBeUndefined();
    const other = new Region('contributor');
    kit.document.active = other;
    await kit.clock.advance(POLL_MS);
    expect(kit.document.active).toBe(other);
    expect(other.focuses).toBe(0);
  });

  it('[DOM-14] with no hash the data region shows the Overview and nothing of the other tabs, the Overview tab link is current and the PR lists are hidden, with the counts of the tab labels (valid)', async () => {
    const kit = makeKit();
    await started(kit);
    const tabs = kit.board.tabs?.innerHTML ?? '';
    expect(dataOf(kit)).toContain('DIAGNOSTIC FINDINGS');
    expect(dataOf(kit)).not.toContain('<h2>OPEN PRS');
    expect(dataOf(kit)).not.toContain('<h2>EVENTS');
    expect(dataOf(kit)).not.toContain('<h2>JOBS');
    expect(tabs).toContain('<a id="tab-overview" href="#/" aria-current="page">Overview</a>');
    expect(tabs.split('aria-current').length - 1).toBe(1);
    expect(tabs).toContain('>PRs<span class="badge" title="PRs">2</span></a>');
    expect(tabs).toContain('>Runs<span class="badge" title="Runs">2</span></a>');
    expect(kit.board.prLists?.hidden).toBe(true);
    expect(kit.board.innerHTML).toContain('<nav id="tabs"><div>');
  });

  it('[DOM-15] a hash change to the Runs tab shows the runs, keeps the contributor in the address and moves the current mark to the Runs tab link (valid)', async () => {
    const kit = makeKit();
    kit.location.search = '?contributor=valorkin';
    await started(kit);
    expect(dataOf(kit)).not.toContain('<h2>RUNS');
    kit.navigate('#/runs');
    expect(kit.location.search).toBe('?contributor=valorkin');
    expect(dataOf(kit)).toContain('<h2>RUNS (1)</h2>');
    expect(dataOf(kit)).not.toContain('DIAGNOSTIC FINDINGS');
    const tabs = kit.board.tabs?.innerHTML ?? '';
    expect(tabs).toContain(
      '<a id="tab-runs" href="#/runs" aria-current="page">Runs<span class="badge" title="Runs">1</span></a>',
    );
    expect(tabs).not.toContain('id="tab-overview" href="#/" aria-current');
    expect(valueOf(kit, 'contributor')).toBe('valorkin');
  });

  it('[DOM-16] an address that opens on #/prs shows the PR lists and the PRs table, #/events hides the lists and shows the events, and an unknown hash shows the Overview (valid and invalid)', async () => {
    const kit = makeKit();
    kit.open('#/prs');
    await started(kit);
    expect(kit.board.prLists?.hidden).toBe(false);
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (2)</h2>');
    kit.navigate('#/events');
    expect(kit.board.prLists?.hidden).toBe(true);
    expect(dataOf(kit)).toContain('<h2>EVENTS (newest 50)</h2>');
    expect(dataOf(kit)).not.toContain('<h2>OPEN PRS');
    kit.navigate('#/x');
    expect(kit.board.prLists?.hidden).toBe(true);
    expect(dataOf(kit)).toContain('DIAGNOSTIC FINDINGS');
    expect(kit.board.tabs?.innerHTML).toContain('id="tab-overview" href="#/" aria-current="page"');
  });

  it('[DOM-17] 30 seconds on the Diagnostics tab keep the tab, show the finding that the clock makes, change the count of its label, give the focus of the tab link back and write no shell (valid)', async () => {
    const kit = makeKit();
    kit.open('#/diagnostics');
    kit.clock.now = Date.parse('2026-12-21T19:26:30Z');
    await started(kit);
    const countOf = (): number =>
      Number(
        /Diagnostics<span class="badge" title="Diagnostics">(\d+)</.exec(
          kit.board.tabs?.innerHTML ?? '',
        )?.[1] ?? Number.NaN,
      );
    const before = countOf();
    expect(before).toBeGreaterThan(0);
    expect(dataOf(kit)).toContain('<h2>FINDINGS (');
    expect(dataOf(kit)).not.toContain('hd-worker-1 holds #384');
    kit.focus('tab-diagnostics');
    const first = kit.document.active;
    expect(first?.id).toBe('tab-diagnostics');
    const shellWrites = kit.board.writes;
    await kit.clock.advance(POLL_MS);
    expect(countOf()).toBe(before + 1);
    expect(dataOf(kit)).toContain(
      'valorkin/mac/hd-worker-1 holds #384 with a lease that ended 5 min ago',
    );
    expect(kit.board.tabs?.innerHTML).toContain('id="tab-diagnostics" class="level-high"');
    expect(kit.board.tabs?.innerHTML).toContain('aria-current="page">Diagnostics');
    expect(kit.document.active?.id).toBe('tab-diagnostics');
    expect(kit.document.active).not.toBe(first);
    expect(kit.document.active?.focuses).toBe(1);
    expect(kit.board.writes).toBe(shellWrites);
  });

  it('[DOM-18] a click on a run button writes run to the address and shows the markers under the row, the run is still open after a read, and a second click closes it (valid)', async () => {
    const kit = makeKit();
    kit.open('#/runs');
    await started(kit);
    const id = 'run-valorkin_2f_mac_2f_hd-worker-1_40_20261221T173253Z';
    expect(dataOf(kit)).toContain(`id="${id}"`);
    expect(dataOf(kit)).not.toContain('class="markers"');
    expect(kit.clickShown(id)).toBe(false);
    expect(kit.location.search).toBe('?run=valorkin%2Fmac%2Fhd-worker-1%4020261221T173253Z');
    expect(dataOf(kit)).toContain('<tr class="markers"><td colSpan="10">');
    expect(dataOf(kit)).toContain('<td>CLAIM</td>');
    await kit.clock.advance(POLL_MS);
    expect(dataOf(kit)).toContain('<tr class="markers">');
    expect(kit.location.search).toBe('?run=valorkin%2Fmac%2Fhd-worker-1%4020261221T173253Z');
    kit.clickShown(id);
    expect(kit.location.search).toBe('');
    expect(dataOf(kit)).not.toContain('class="markers"');
  });

  it('[DOM-19] a click on a run sort head writes runsort next to the other keys, a second click writes runorder desc, and the head keeps the focus after the click and after a read (valid)', async () => {
    const kit = makeKit();
    kit.open('#/runs');
    kit.location.search = '?sort=updated';
    await started(kit);
    kit.focus('runsort-worker');
    const before = kit.document.active;
    kit.click('runsort-worker');
    expect(kit.location.search).toBe('?sort=updated&runsort=worker');
    expect(dataOf(kit)).toContain('worker ▲</button>');
    expect(kit.document.active?.id).toBe('runsort-worker');
    expect(kit.document.active).not.toBe(before);
    expect(kit.document.active?.focuses).toBe(1);
    kit.click('runsort-worker');
    expect(kit.location.search).toBe('?sort=updated&runsort=worker&runorder=desc');
    await kit.clock.advance(POLL_MS);
    expect(kit.document.active?.id).toBe('runsort-worker');
    expect(dataOf(kit)).toContain('worker ▼</button>');
    kit.click('runsort-bogus');
    expect(kit.location.search).toBe('?sort=updated&runsort=worker&runorder=desc');
  });

  it('[DOM-20] a click on a stage link of the Overview is prevented, writes the stage to the address with #/prs, filters the rows and shows the PR lists, and a click on a tab link is left to the browser (valid)', async () => {
    const kit = makeKit();
    await started(kit);
    expect(kit.clickShown('tab-runs')).toBe(false);
    expect(kit.location.hash).toBe('');
    expect(dataOf(kit)).toContain('id="stage-green"');
    expect(kit.clickShown('stage-green')).toBe(true);
    expect(kit.location.search).toBe('?stage=green');
    expect(kit.location.hash).toBe('#/prs');
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (1)</h2>');
    expect(dataOf(kit)).toContain('#3610</a>');
    expect(dataOf(kit)).not.toContain('#3611</a>');
    expect(kit.board.prLists?.hidden).toBe(false);
    expect(valueOf(kit, 'stage')).toBe('green');
    expect(kit.board.tabs?.innerHTML).toContain('id="tab-prs" href="#/prs" aria-current="page"');
    await kit.clock.advance(POLL_MS);
    expect(kit.location.search).toBe('?stage=green');
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (1)</h2>');
  });

  it('[DOM-21] an address with a runner card scrolls to that card once, a read does not scroll again, the same address after another tab scrolls again, and a hostile card does not throw and does not scroll (valid and exceptional)', async () => {
    const kit = makeKit();
    kit.open('#/runners/valorkin_mac');
    await started(kit);
    expect(dataOf(kit)).toContain('id="card-valorkin_mac"');
    expect(kit.scrolled).toStrictEqual(['card-valorkin_mac']);
    await kit.clock.advance(2 * POLL_MS);
    expect(kit.scrolled).toStrictEqual(['card-valorkin_mac']);
    kit.navigate('#/runners');
    expect(kit.scrolled).toHaveLength(1);
    kit.navigate('#/runners/valorkin_mac');
    expect(kit.scrolled).toHaveLength(2);
    kit.navigate('#/runners/%22%3E%3Cimg%20x%3E');
    kit.navigate('#/runners/nobody_here');
    expect(kit.scrolled).toHaveLength(2);
    expect(dataOf(kit)).not.toContain('<img');
  });

  it('[DOM-22] with the contributor of the address the counts of the tab labels follow the filter (valid)', async () => {
    const kit = makeKit();
    kit.location.search = '?contributor=viktoriialurie';
    await started(kit);
    const tabs = kit.board.tabs?.innerHTML ?? '';
    expect(tabs).toContain('>PRs<span class="badge" title="PRs">1</span></a>');
    expect(tabs).toContain('>Runs<span class="badge" title="Runs">0</span></a>');
    kit.choose('contributor', 'valorkin');
    expect(kit.board.tabs?.innerHTML).toContain('>PRs<span class="badge" title="PRs">1</span></a>');
    expect(kit.board.tabs?.innerHTML).toContain(
      '>Runs<span class="badge" title="Runs">1</span></a>',
    );
    kit.choose('contributor', '');
    expect(kit.board.tabs?.innerHTML).toContain('>PRs<span class="badge" title="PRs">2</span></a>');
    expect(kit.board.tabs?.innerHTML).toContain(
      '>Runs<span class="badge" title="Runs">2</span></a>',
    );
  });
  it('[DOM-23] any element with an id in the data region or the tab row gets the focus back after a read, by its id and with no scroll, and an element outside the region does not (valid and exceptional)', async () => {
    const kit = makeKit();
    await started(kit);
    const ids = ['all-findings', 'all-runners', 'group-D-16', 'runner-valorkin_mac', 'stage-green'];
    for (const id of ids) {
      kit.focus(id);
      const before = kit.document.active;
      expect(before?.id, id).toBe(id);
      await kit.clock.advance(POLL_MS);
      const after = kit.document.active;
      expect(after?.id, id).toBe(id);
      expect(after, id).not.toBe(before);
      expect(after?.focuses, id).toBe(1);
      expect(after?.focusOptions, id).toStrictEqual([{ preventScroll: true }]);
    }
    kit.navigate('#/diagnostics');
    const evidence = 'finding-D-16-1';
    expect(dataOf(kit)).toContain(`<a id="${evidence}" href="${GITHUB}/`);
    kit.focus(evidence);
    await kit.clock.advance(POLL_MS);
    expect(kit.document.active?.id).toBe(evidence);
    expect(kit.document.active?.focuses).toBe(1);
    kit.navigate('#/runs');
    const run = 'run-valorkin_2f_mac_2f_hd-worker-1_40_20261221T173253Z';
    kit.focus(run);
    await kit.clock.advance(POLL_MS);
    expect(kit.document.active?.id).toBe(run);
    const outside = new Region('contributor');
    kit.document.active = outside;
    await kit.clock.advance(POLL_MS);
    expect(kit.document.active).toBe(outside);
    expect(outside.focuses).toBe(0);
    kit.document.active = undefined;
    await kit.clock.advance(POLL_MS);
    expect(kit.document.active).toBeUndefined();
  });

  it('[DOM-24] a click on a run row opens its markers whether the cell or the button is hit, a second click closes it, and a click on a link inside the row changes nothing (valid and invalid)', async () => {
    const kit = makeKit();
    kit.open('#/runs');
    await started(kit);
    const key = 'valorkin/mac/hd-worker-1@20261221T173253Z';
    const id = 'run-valorkin_2f_mac_2f_hd-worker-1_40_20261221T173253Z';
    expect(dataOf(kit)).toContain(`<tr data-run="${key}">`);
    expect(kit.clickRow(key, 'link')).toBe(false);
    expect(kit.location.search).toBe('');
    expect(kit.clickRow(key, 'cell')).toBe(false);
    expect(kit.location.search).toBe('?run=valorkin%2Fmac%2Fhd-worker-1%4020261221T173253Z');
    expect(dataOf(kit)).toContain('<tr class="markers">');
    kit.clickRow(key, 'link');
    expect(kit.location.search).toBe('?run=valorkin%2Fmac%2Fhd-worker-1%4020261221T173253Z');
    kit.clickRow(key, 'button', id);
    expect(kit.location.search).toBe('');
    kit.clickRow(key, 'button', id);
    expect(kit.location.search).toBe('?run=valorkin%2Fmac%2Fhd-worker-1%4020261221T173253Z');
    kit.clickRow('nope', 'cell');
    kit.click('data');
    expect(kit.location.search).toBe('?run=valorkin%2Fmac%2Fhd-worker-1%4020261221T173253Z');
  });

  it('[DOM-25] a click on a stage link of the Overview adds a history entry, Back shows the Overview again, and a click with meta, ctrl or shift or with another button is left to the browser (valid and invalid)', async () => {
    const kit = makeKit();
    await started(kit);
    for (const modifiers of [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
      { button: 1 },
      { button: 2 },
    ]) {
      expect(kit.clickShown('stage-green', modifiers), JSON.stringify(modifiers)).toBe(false);
      expect(kit.pushes).toStrictEqual([]);
      expect(kit.location.search).toBe('');
      expect(dataOf(kit)).toContain('DIAGNOSTIC FINDINGS');
    }
    expect(kit.clickShown('stage-green', { button: 0 })).toBe(true);
    expect(kit.pushes).toStrictEqual([`${ORIGIN}/?stage=green#/prs`]);
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (1)</h2>');
    kit.back('', '');
    expect(dataOf(kit)).toContain('DIAGNOSTIC FINDINGS');
    expect(dataOf(kit)).not.toContain('<h2>OPEN PRS');
    expect(kit.board.prLists?.hidden).toBe(true);
    expect(valueOf(kit, 'stage')).toBe('');
    kit.back('?stage=green', '#/prs');
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (1)</h2>');
    expect(kit.board.prLists?.hidden).toBe(false);
  });

  it('[DOM-26] stop removes every listener that start added and a render after it does nothing, so a late hash change or Back writes no page (valid and exceptional)', async () => {
    const kit = makeKit();
    const result = startBoard(kit.host, kit.store.commentStore);
    await flush();
    expect(kit.board.listenerCount()).toBe(2);
    expect(kit.windowListeners.get('hashchange')).toHaveLength(1);
    expect(kit.windowListeners.get('popstate')).toHaveLength(1);
    expect(kit.document.listeners).toHaveLength(1);
    const late = [
      ...(kit.windowListeners.get('hashchange') ?? []),
      ...(kit.windowListeners.get('popstate') ?? []),
    ];
    expect(late).toHaveLength(2);
    if (result.kind === 'ok') result.value.stop();
    expect(kit.board.listenerCount()).toBe(0);
    expect(kit.windowListeners.get('hashchange')).toStrictEqual([]);
    expect(kit.windowListeners.get('popstate')).toStrictEqual([]);
    expect(kit.document.listeners).toStrictEqual([]);
    const writes = kit.board.data?.writes ?? 0;
    kit.open('#/runs');
    for (const listener of late) listener();
    expect(kit.board.data?.writes).toBe(writes);
    expect(dataOf(kit)).toContain('DIAGNOSTIC FINDINGS');
  });

  it('[DOM-27] after a reload the stored comments show with no count on the PRs label, open PRs unknown, one line that the PR findings are not read and no wrong zero on the PRs tab, and the first finished read gives the counts (valid)', async () => {
    const kit = makeKit();
    kit.store.loaded = STORED;
    let release: () => void = () => undefined;
    kit.net.hang = new Promise<void>((resolve) => {
      release = resolve;
    });
    await started(kit);
    const tabs = (): string => kit.board.tabs?.innerHTML ?? '';
    expect(tabs()).toContain(
      '<a id="tab-prs" href="#/prs">PRs<span class="badge" title="PRs">…</span></a>',
    );
    expect(dataOf(kit)).toContain('open PRs unknown');
    expect(dataOf(kit)).toContain('<span class="label">OPEN PRS</span> unknown</p>');
    expect(dataOf(kit)).toContain('The PRs are not read yet');
    kit.navigate('#/prs');
    expect(dataOf(kit)).toContain('<h2>OPEN PRS (unknown)</h2>');
    expect(dataOf(kit)).not.toContain('<h2>OPEN PRS (0)</h2>');
    kit.navigate('#/diagnostics');
    expect(dataOf(kit)).toContain('The PRs are not read yet');
    release();
    kit.net.hang = undefined;
    await flush();
    expect(tabs()).toContain('>PRs<span class="badge" title="PRs">2</span></a>');
    expect(dataOf(kit)).not.toContain('The PRs are not read yet');
  });
});
