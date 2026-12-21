import { panic, yieldNow } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { POLL_MS, STALE_MS } from '../src/config.ts';
import { WAKE_FLOOR_MS, startBoard } from '../src/airlocks/dom.ts';
import type { BoardHost } from '../src/airlocks/dom.ts';
import type { FetchInit, ResponseLike } from '../src/index.ts';

const START = Date.parse('2026-12-21T18:52:00Z');
const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const KEY = 'factory-board-token';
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

class Region {
  writes = 0;
  scrolls: Cell[] = [];
  spans: Cell[] = [];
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
  }
  querySelector: (selector: string) => unknown = () => null;
  querySelectorAll(selector: string): readonly Cell[] {
    return selector === '.scroll'
      ? this.scrolls
      : this.spans.filter((span) => `[${span.attribute}]` === selector);
  }
  addEventListener: (type: string, listener: (event: HostEvent) => void) => void = () => undefined;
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

class Input {
  value = '';
}

class Form {
  readonly id = 'token-form';
  readonly input = new Input();
  readonly elements = {
    namedItem: (name: string): unknown => (name === 'token' ? this.input : null),
  };
}

interface HostEvent {
  readonly target: unknown;
  readonly preventDefault: () => void;
}

class Board extends Region {
  data: Region | undefined;
  select: Select | undefined;
  form: Form | undefined;
  readonly listeners = new Map<string, ((event: HostEvent) => void)[]>();
  constructor() {
    super('board');
  }
  override get innerHTML(): string {
    return super.innerHTML;
  }
  override set innerHTML(html: string) {
    super.innerHTML = html;
    this.data = html.includes('id="data"') ? new Region('data') : undefined;
    this.select = html.includes('id="contributor"') ? new Select('contributor') : undefined;
    this.form = html.includes('id="token-form"') ? new Form() : undefined;
  }
  override querySelector = (selector: string): unknown => {
    if (selector === '#contributor') return this.select ?? null;
    return selector === '#data' ? (this.data ?? null) : null;
  };
  override querySelectorAll(selector: string): readonly Cell[] {
    return this.data?.querySelectorAll(selector) ?? [];
  }
  override addEventListener = (type: string, listener: (event: HostEvent) => void): void => {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  };
  dispatch(type: string, target: unknown): boolean {
    let prevented = false;
    for (const listener of this.listeners.get(type) ?? []) {
      listener({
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

const START_LINE = `CONTRIBUTE START ${START_AT} start=valorkin/mac@20261221T152551Z login=valorkin machine=mac prefix=hd slots=hd-worker-1:codex:gpt-6-luna`;
const COMMENTS = [
  comment(9001, 3050, 'valorkin', START_LINE, START_AT),
  comment(
    9002,
    384,
    'valorkin',
    'CLAIM stage=red worker=valorkin/mac/hd-worker-1 model=gpt-6-luna lease-until=2026-12-21T19:21:48Z step=in-red head=none run=valorkin/mac/hd-worker-1@20261221T173253Z',
    '2026-12-21T18:51:00Z',
  ),
  comment(
    9003,
    300,
    'vik<img src=x onerror=alert(1)>',
    'CLAIM stage=red worker=vl-luna-5 model=gpt-6-luna lease-until=2026-12-21T19:20:00Z step=in-red head=none run=vl-luna-5@20261221T173253Z',
    '2026-12-21T18:50:00Z',
  ),
];
const PULL = {
  number: 3610,
  title: 'a pull request',
  url: `${GITHUB}/pull/3610`,
  isDraft: false,
  updatedAt: '2026-12-21T18:48:00Z',
  body: 'Closes #3024',
  headRefOid: 'abc',
  author: { login: 'valorkin' },
  labels: { nodes: [] },
  closingIssuesReferences: { nodes: [] },
  commits: { nodes: [] },
};

interface Kit {
  readonly host: BoardHost;
  readonly board: Board;
  readonly clock: Clock;
  readonly store: Map<string, string>;
  readonly calls: Call[];
  readonly net: { mode: Mode; resetAt: number; hang: Promise<void> | undefined };
  readonly document: { visibilityState: string; listeners: (() => void)[] };
  readonly storage: { throwOn: 'get' | 'set' | undefined };
  readonly location: { search: string; href: string };
  readonly submit: (token: string) => void;
  readonly click: (id: string) => void;
  readonly toggle: () => Promise<void>;
  readonly reads: () => number;
}

function makeKit(): Kit {
  const clock = new Clock();
  const board = new Board();
  const store = new Map<string, string>();
  const calls: Call[] = [];
  const net: Kit['net'] = { mode: 'ok', resetAt: 0, hang: undefined };
  const document: Kit['document'] = { visibilityState: 'visible', listeners: [] };
  const storage: Kit['storage'] = { throwOn: undefined };
  const location = { search: '', href: 'http://127.0.0.1:4180/' };
  const fetch = async (url: string, init: FetchInit): Promise<ResponseLike> => {
    const conditional = init.headers['If-None-Match'] !== undefined;
    calls.push({
      at: clock.now,
      url: url.replace('https://api.github.com', ''),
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
        pullRequests: { totalCount: 39, nodes: [PULL] },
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
      addEventListener: (_type, listener) => document.listeners.push(listener),
    },
    localStorage: {
      getItem: (key) => {
        if (storage.throwOn === 'get') panic(new TypeError('storage <b>denied</b>'));
        return store.get(key) ?? null;
      },
      setItem: (key, value) => {
        if (storage.throwOn === 'set') panic(new TypeError('quota <i>full</i>'));
        store.set(key, value);
      },
      removeItem: (key) => {
        store.delete(key);
      },
    },
    location,
    history: {
      replaceState: (_state, _unused, url) => {
        location.href = url.href;
        location.search = url.search;
      },
    },
    Date: { now: () => clock.now },
    HTMLElement: Region,
    HTMLFormElement: Form,
    HTMLSelectElement: Select,
    HTMLInputElement: Input,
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
    storage,
    location,
    submit: (token) => {
      if (board.form === undefined) return;
      board.form.input.value = token;
      board.dispatch('submit', board.form);
    },
    click: (id) => board.dispatch('click', new Region(id)),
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

async function started(kit: Kit, token: string | null = 'tok'): Promise<void> {
  if (token !== null) kit.store.set(KEY, token);
  const result = startBoard(kit.host);
  expect(result.kind).toBe('ok');
  await flush();
}

describe('factory board page wiring: unit tests generated from this BDD description: Given a stub host with a document root, localStorage, a location, timers that the test controls, a fetch and a visibility state, When the board starts, a token is saved or forgotten, the tab is hidden and shown, and the clock runs, Then with no token only the form shows and nothing is fetched (DOM-01); a saved token is stored, read and rendered with every fetch set to redirect error (DOM-02); a hidden tab does not read and a wake reads (DOM-03); forget shows the form, resets the memory, sends the old token never again and drops the result of a read in flight (DOM-04); a wake never starts a read before the limit reset or inside the floor after a read (DOM-05); the status badge follows the clock between reads (DOM-06); a publish keeps the controls, the select and the scroll positions (DOM-07); a failing localStorage or a failing start shows an escaped message (DOM-08); an empty stored token is no token (DOM-09); an unknown contributor is added as an option (DOM-10); stop ends the polling (DOM-11)', () => {
  it('[DOM-01] with no token only the form is shown and no fetch is sent in 65 seconds (valid)', async () => {
    const kit = makeKit();
    await started(kit, null);
    expect(kit.board.innerHTML).toContain('id="token-form"');
    expect(kit.board.innerHTML).toContain('method="post"');
    expect(kit.board.innerHTML).not.toContain('<table');
    await kit.clock.advance(65 * SECOND_MS);
    expect(kit.calls).toEqual([]);
  });

  it('[DOM-02] a submitted token is trimmed, stored, read at once and rendered, a blank submit stores nothing, every fetch says redirect error and the head count comes from the total of the read (valid and invalid)', async () => {
    const kit = makeKit();
    await started(kit, null);
    expect(kit.board.dispatch('submit', kit.board.form)).toBe(true);
    kit.submit('   ');
    await flush();
    expect(kit.store.get(KEY)).toBeUndefined();
    expect(kit.calls).toEqual([]);
    kit.submit('  tok  ');
    await flush();
    expect(kit.store.get(KEY)).toBe('tok');
    expect(kit.reads()).toBe(1);
    expect(kit.calls.length).toBeGreaterThan(1);
    for (const call of kit.calls) {
      expect(call.auth).toBe('Bearer tok');
      expect(call.redirect).toBe('error');
    }
    const html = kit.board.text();
    expect(html).toContain('open PRs 39');
    expect(html).toContain('valorkin / mac');
    expect(html).toContain('vik&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
    expect(kit.board.innerHTML).not.toContain('id="token-form"');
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

  it('[DOM-04] forget shows the form, sends nothing, never sends the old token again, drops the read in flight, and the next token starts with a full read (valid and exceptional)', async () => {
    const kit = makeKit();
    await started(kit);
    expect(kit.reads()).toBe(1);
    await kit.clock.advance(POLL_MS);
    expect(kit.calls.filter((call) => call.url.includes('/issues/3050/'))).toHaveLength(1);
    let release: () => void = () => undefined;
    kit.net.hang = new Promise<void>((resolve) => {
      release = resolve;
    });
    await kit.clock.advance(POLL_MS);
    const inFlight = kit.calls.length;
    kit.click('forget-token');
    await flush();
    expect(kit.store.has(KEY)).toBe(false);
    expect(kit.board.innerHTML).toContain('id="token-form"');
    const writes = kit.board.writes;
    release();
    kit.net.hang = undefined;
    await flush();
    expect(kit.board.writes).toBe(writes);
    expect(kit.board.innerHTML).toContain('id="token-form"');
    expect(kit.board.innerHTML).not.toContain('<table');
    await kit.clock.advance(95 * SECOND_MS);
    expect(kit.calls).toHaveLength(inFlight);
    kit.calls.length = 0;
    kit.submit('second');
    await flush();
    expect(kit.reads()).toBe(1);
    expect(kit.calls.map((call) => call.auth)).toEqual(kit.calls.map(() => 'Bearer second'));
    expect(kit.calls.filter((call) => call.url.includes('/issues/3050/'))).toHaveLength(1);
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

  it('[DOM-07] a publish keeps the shell, the select and the scroll positions and replaces only the data region (valid)', async () => {
    const kit = makeKit();
    await started(kit);
    const { select } = kit.board;
    const shellWrites = kit.board.writes;
    expect(select).toBeDefined();
    expect(kit.board.innerHTML).toContain('id="forget-token"');
    expect(kit.board.innerHTML).toContain('times are UTC');
    const firstData = kit.board.data;
    const firstWrites = firstData?.writes ?? 0;
    const scroll = firstData?.scrolls[0];
    expect(scroll).toBeDefined();
    if (scroll !== undefined) scroll.scrollLeft = 120;
    await kit.clock.advance(POLL_MS);
    expect(kit.board.select).toBe(select);
    expect(kit.board.writes).toBe(shellWrites);
    expect(kit.board.data).toBe(firstData);
    expect(firstData?.writes).toBeGreaterThan(firstWrites);
    expect(firstData?.scrolls[0]?.scrollLeft).toBe(120);
  });

  it('[DOM-08] a getItem that throws, a setItem that throws and a bad start each give an escaped message and no blank page (invalid and exceptional)', async () => {
    const reading = makeKit();
    reading.storage.throwOn = 'get';
    await started(reading, null);
    expect(reading.board.innerHTML).toContain('id="token-form"');
    expect(reading.board.innerHTML).toContain('storage &lt;b&gt;denied&lt;/b&gt;');
    expect(reading.board.innerHTML).not.toContain('<b>');
    const writing = makeKit();
    await started(writing, null);
    writing.storage.throwOn = 'set';
    writing.submit('tok');
    await flush();
    expect(writing.board.innerHTML).toContain('id="token-form"');
    expect(writing.board.innerHTML).toContain('quota &lt;i&gt;full&lt;/i&gt;');
    expect(writing.calls).toEqual([]);
    const broken = makeKit();
    const result = startBoard({
      ...broken.host,
      document: {
        ...broken.host.document,
        querySelector: () => {
          panic(new TypeError('no document'));
        },
      },
    });
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.message : '').toBe('no document');
  });

  it('[DOM-09] a stored empty token is no token: the form shows and nothing is fetched (invalid)', async () => {
    const kit = makeKit();
    await started(kit, '');
    expect(kit.board.innerHTML).toContain('id="token-form"');
    await kit.clock.advance(65 * SECOND_MS);
    expect(kit.calls).toEqual([]);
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
    const result = startBoard(kit.host);
    expect(result.kind).toBe('ok');
    kit.store.set(KEY, 'tok');
    if (result.kind === 'ok') result.value.stop();
    await kit.clock.advance(2 * POLL_MS);
    expect(kit.calls).toEqual([]);
    expect(kit.clock.pendingTimeouts()).toEqual([]);
    expect(kit.clock.timers.size).toBe(0);
  });
});
