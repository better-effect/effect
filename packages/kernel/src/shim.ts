import { panic } from './panic.ts';

interface AbortNotice {
  readonly type: 'abort';
  readonly target: unknown;
}

type AbortHandler = (this: unknown, event: AbortNotice) => unknown;

type AbortListener = AbortHandler | { readonly handleEvent: (event: AbortNotice) => unknown };

type Abort = (reason?: unknown) => void;

interface Registration {
  readonly listener: AbortListener;
  readonly owner: AbortSignal | undefined;
  readonly expire: () => void;
}

function isLive(registration: Registration): boolean {
  return registration.owner?.aborted !== true;
}

function reasonNamed(name: string, message: string): unknown {
  if (typeof DOMException === 'function') return new DOMException(message, name);
  const error = new TypeError(message);
  Object.defineProperty(error, 'name', { value: name, writable: true, configurable: true });
  return error;
}

function notify(listener: AbortListener, event: AbortNotice): void {
  try {
    if (typeof listener === 'function') Reflect.apply(listener, event.target, [event]);
    else listener.handleEvent(event);
  } catch (error) {
    queueMicrotask(() => panic(error));
  }
}

function isSyntheticAbort(event: unknown): boolean {
  return typeof event === 'object' && event !== null && Reflect.get(event, 'isTrusted') === false;
}

function protectedListen(source: AbortSignal, listener: (event: unknown) => void): void {
  const host: unknown = Reflect.get(globalThis, 'process');
  if (typeof host !== 'object' || host === null) return;
  const load: unknown = Reflect.get(host, 'getBuiltinModule');
  if (typeof load !== 'function') return;
  const events: unknown = Reflect.apply(load, host, ['node:events']);
  if (typeof events !== 'function') return;
  const add: unknown = Reflect.get(events, 'addAbortListener');
  if (typeof add === 'function') Reflect.apply(add, events, [source, listener]);
}

interface Guard {
  readonly hearers: Set<(event?: unknown) => void>;
  readonly backup: (event: unknown) => void;
}

function createSubscribe(): (
  source: AbortSignal,
  heard: (event?: unknown) => void,
  until: AbortSignal,
) => void {
  const guards = new WeakMap<AbortSignal, Guard>();
  const guardOf = (source: AbortSignal): Guard => {
    const known = guards.get(source);
    if (known !== undefined) return known;
    const hearers = new Set<(event?: unknown) => void>();
    let seen: unknown;
    const backup = (event: unknown): void => {
      if (isSyntheticAbort(event)) {
        if (!source.aborted) protectedListen(source, backup);
        return;
      }
      const fresh = event !== seen;
      seen = event;
      if (fresh) for (const heard of hearers) heard(event);
      if (!source.aborted) protectedListen(source, backup);
    };
    const guard = { hearers, backup };
    guards.set(source, guard);
    protectedListen(source, backup);
    return guard;
  };
  return (source, heard, until) => {
    source.addEventListener('abort', heard);
    const guard = guardOf(source);
    guard.hearers.add(heard);
    until.addEventListener('abort', () => {
      source.removeEventListener('abort', heard);
      guard.hearers.delete(heard);
      if (guard.hearers.size > 0) return;
      source.removeEventListener('abort', guard.backup);
      guards.delete(source);
    });
  };
}

const subscribe = Object.freeze(createSubscribe());

function watch(sources: ReadonlySet<AbortSignal>, abort: Abort): () => void {
  const cleanup = new AbortController();
  const reported = new Set<AbortSignal>();
  const settle = (reason: unknown): void => {
    if (cleanup.signal.aborted) return;
    cleanup.abort();
    abort(reason);
  };
  for (const source of sources) {
    const heard = (event?: unknown): void => {
      if (!source.aborted || isSyntheticAbort(event)) return;
      reported.add(source);
      const missing = [...sources].filter((peer) => peer.aborted && !reported.has(peer));
      if (missing.length <= 1) settle((missing[0] ?? source).reason);
    };
    subscribe(source, heard, cleanup.signal);
  }
  return () => {
    cleanup.abort();
  };
}

class ShimAbortSignal {
  onabort: AbortHandler | null = null;
  #aborted = false;
  #reason: unknown;
  #listeners: readonly Registration[] = [];
  #release: () => void = () => undefined;
  readonly #roots = new Set<AbortSignal>();
  readonly #dependents = new Set<ShimAbortSignal>();

  static any(signals: Iterable<AbortSignal>): ShimAbortSignal {
    let abort: Abort = () => undefined;
    const joined = new ShimAbortSignal((own) => {
      abort = own;
    });
    const sources = new Set<AbortSignal>();
    for (const signal of signals) {
      if (signal.aborted) {
        sources.add(signal);
        break;
      }
      for (const root of ShimAbortSignal.#rootsOf(signal)) sources.add(root);
    }
    const done = [...sources].find((source) => source.aborted);
    if (done === undefined) joined.#follow(sources, abort);
    else abort(done.reason);
    return joined;
  }

  static #rootsOf(signal: AbortSignal): Iterable<AbortSignal> {
    if (!(signal instanceof ShimAbortSignal) || signal.#roots.size === 0) return [signal];
    for (const root of signal.#roots) if (root.aborted) return [signal];
    return signal.#roots;
  }

  constructor(start: (abort: Abort) => void) {
    start((reason) => {
      this.#abort(reason);
    });
  }

  get aborted(): boolean {
    return this.#aborted;
  }

  get reason(): unknown {
    return this.#reason;
  }

  addEventListener(
    type: string,
    listener: AbortListener | null | undefined,
    options?: boolean | AddEventListenerOptions | null,
  ): void {
    if (type !== 'abort' || listener == null || this.#aborted) return;
    this.#listen(listener, typeof options === 'object' ? options?.signal : undefined);
  }

  removeEventListener(type: string, listener: AbortListener | null | undefined): void {
    if (type !== 'abort') return;
    const known = this.#find(listener);
    if (known !== undefined) this.#drop(known);
  }

  #find(listener: AbortListener | null | undefined): Registration | undefined {
    return this.#listeners.find((known) => known.listener === listener);
  }

  #listen(listener: AbortListener, owner: AbortSignal | undefined): void {
    if (owner?.aborted === true) return;
    const known = this.#find(listener);
    if (known !== undefined && isLive(known)) return;
    if (known !== undefined) this.#drop(known);
    const registration: Registration = {
      listener,
      owner,
      expire: () => {
        if (owner?.aborted === true) this.#drop(registration);
      },
    };
    this.#listeners = [...this.#listeners, registration];
    owner?.addEventListener('abort', registration.expire);
  }

  #drop(registration: Registration): void {
    this.#listeners = this.#listeners.filter((known) => known !== registration);
    registration.owner?.removeEventListener('abort', registration.expire);
  }

  #follow(sources: ReadonlySet<AbortSignal>, abort: Abort): void {
    const foreign = new Set<AbortSignal>();
    for (const source of sources) {
      this.#roots.add(source);
      if (source instanceof ShimAbortSignal) source.#dependents.add(this);
      else foreign.add(source);
    }
    if (foreign.size > 0) this.#release = watch(foreign, abort);
  }

  #abort(reason: unknown = reasonNamed('AbortError', 'the operation was aborted')): void {
    if (this.#aborted) return;
    const targets = [this, ...this.#dependents];
    this.#dependents.clear();
    const committed = targets.filter((signal) => {
      const ahead = signal === this ? [] : signal.#abortedForeignRoots();
      if (ahead.length > 1) return false;
      signal.#commit(ahead[0] === undefined ? reason : ahead[0].reason);
      return true;
    });
    for (const signal of committed) signal.#fire();
  }

  #abortedForeignRoots(): readonly AbortSignal[] {
    return [...this.#roots].filter((root) => !(root instanceof ShimAbortSignal) && root.aborted);
  }

  #commit(reason: unknown): void {
    this.#aborted = true;
    this.#reason = reason;
    for (const root of this.#roots) {
      if (root instanceof ShimAbortSignal) root.#dependents.delete(this);
    }
    this.#roots.clear();
    this.#release();
  }

  #fire(): void {
    const event: AbortNotice = { type: 'abort', target: this };
    for (const registration of this.#listeners) {
      if (this.#listeners.includes(registration) && isLive(registration)) {
        notify(registration.listener, event);
      }
    }
    for (const registration of this.#listeners) this.#drop(registration);
    if (typeof this.onabort === 'function') notify(this.onabort, event);
  }
}

class ShimAbortController {
  readonly signal: ShimAbortSignal;
  readonly #abort: Abort;

  constructor() {
    let abort: Abort = () => undefined;
    this.signal = new ShimAbortSignal((own) => {
      abort = own;
    });
    this.#abort = abort;
  }

  abort(reason?: unknown): void {
    this.#abort(reason);
  }
}

function throwIfAborted(this: AbortSignal): void {
  if (this.aborted) panic(this.reason);
}

function abortedSignal(reason?: unknown): AbortSignal {
  const controller = new AbortController();
  controller.abort(reason);
  return controller.signal;
}

function createAny(): (signals: Iterable<AbortSignal>) => AbortSignal {
  const joins = new WeakMap<AbortSignal, ReadonlySet<AbortSignal>>();
  const stableRoots = (signal: AbortSignal): Iterable<AbortSignal> => {
    const roots = joins.get(signal);
    if (roots === undefined) return [signal];
    for (const root of roots) if (root.aborted) return [signal];
    return roots;
  };
  return (signals) => {
    const controller = new AbortController();
    const sources = new Set<AbortSignal>();
    for (const signal of signals) {
      if (signal.aborted) {
        sources.add(signal);
        break;
      }
      for (const root of stableRoots(signal)) sources.add(root);
    }
    const done = [...sources].find((source) => source.aborted);
    if (done === undefined) {
      watch(sources, (reason) => {
        controller.abort(reason);
      });
      joins.set(controller.signal, sources);
    } else controller.abort(done.reason);
    return controller.signal;
  };
}

function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => {
    controller.abort(reasonNamed('TimeoutError', 'the operation timed out'));
  }, ms);
  return controller.signal;
}

function lacks(owner: object, name: string): boolean {
  return typeof Reflect.get(owner, name) !== 'function';
}

function define(owner: object, name: string, value: unknown): void {
  Object.defineProperty(owner, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}

function fill(owner: object, name: string, value: unknown): void {
  if (lacks(owner, name)) define(owner, name, value);
}

function install(): void {
  if (lacks(globalThis, 'AbortController')) {
    define(globalThis, 'AbortController', ShimAbortController);
    define(globalThis, 'AbortSignal', ShimAbortSignal);
  }
  fill(globalThis, 'AbortSignal', new AbortController().signal.constructor);
  fill(AbortSignal, 'abort', abortedSignal);
  fill(AbortSignal, 'any', createAny());
  fill(AbortSignal, 'timeout', timeoutSignal);
  fill(AbortSignal.prototype, 'throwIfAborted', throwIfAborted);
}

install();
