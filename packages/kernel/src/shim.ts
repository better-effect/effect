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
    if (typeof listener === 'function') listener.call(event.target, event);
    else listener.handleEvent(event);
  } catch (error) {
    queueMicrotask(() => panic(error));
  }
}

class ShimAbortSignal {
  onabort: AbortHandler | null = null;
  #aborted = false;
  #reason: unknown;
  #listeners: readonly Registration[] = [];
  #sources: readonly ShimAbortSignal[] = [];
  #dependents: readonly ShimAbortSignal[] = [];

  // Links two own signals without an event, so no listener can run between the two aborts.
  static follow(source: AbortSignal, joined: AbortSignal): boolean {
    if (!(source instanceof ShimAbortSignal && joined instanceof ShimAbortSignal)) return false;
    source.#dependents = [...source.#dependents, joined];
    joined.#sources = [...joined.#sources, source];
    return true;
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
        this.#drop(registration);
      },
    };
    this.#listeners = [...this.#listeners, registration];
    owner?.addEventListener('abort', registration.expire, { once: true });
  }

  #drop(registration: Registration): void {
    this.#listeners = this.#listeners.filter((known) => known !== registration);
    registration.owner?.removeEventListener('abort', registration.expire);
  }

  #abort(reason: unknown = reasonNamed('AbortError', 'the operation was aborted')): void {
    for (const signal of this.#commit(reason)) signal.#fire();
  }

  // Every dependent has its reason before the first listener runs.
  #commit(reason: unknown): readonly ShimAbortSignal[] {
    if (this.#aborted) return [];
    this.#aborted = true;
    this.#reason = reason;
    for (const source of this.#sources) {
      source.#dependents = source.#dependents.filter((known) => known !== this);
    }
    this.#sources = [];
    const dependents = this.#dependents;
    this.#dependents = [];
    return [this, ...dependents.flatMap((dependent) => dependent.#commit(reason))];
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

function anySignal(signals: Iterable<AbortSignal>): AbortSignal {
  const controller = new AbortController();
  const sources: AbortSignal[] = [];
  for (const source of signals) {
    if (source.aborted) {
      controller.abort(source.reason);
      break;
    }
    sources.push(source);
    if (ShimAbortSignal.follow(source, controller.signal)) continue;
    source.addEventListener(
      'abort',
      () => {
        // A host lets a script dispatch `abort` on a live signal.
        if (!source.aborted) return;
        // An aborted peer that has not reported yet aborted first: its listeners aborted this one.
        const first = sources.find((peer) => peer !== source && peer.aborted) ?? source;
        controller.abort(first.reason);
      },
      { signal: controller.signal },
    );
  }
  return controller.signal;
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
  fill(AbortSignal, 'any', anySignal);
  fill(AbortSignal, 'timeout', timeoutSignal);
  fill(AbortSignal.prototype, 'throwIfAborted', throwIfAborted);
}

install();
