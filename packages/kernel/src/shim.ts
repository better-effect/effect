import { panic } from './panic.ts';

interface AbortNotice {
  readonly type: 'abort';
  readonly target: unknown;
}

type AbortHandler = (this: unknown, event: AbortNotice) => unknown;

type AbortListener = AbortHandler | { readonly handleEvent: (event: AbortNotice) => unknown };

type Abort = (reason?: unknown) => void;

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
  #listeners: readonly AbortListener[] = [];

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
    if (this.#listeners.includes(listener)) return;
    this.#listen(listener, typeof options === 'object' ? options?.signal : undefined);
  }

  removeEventListener(type: string, listener: AbortListener | null | undefined): void {
    if (type !== 'abort') return;
    this.#listeners = this.#listeners.filter((known) => known !== listener);
  }

  #listen(listener: AbortListener, owner: AbortSignal | undefined): void {
    if (owner?.aborted === true) return;
    this.#listeners = [...this.#listeners, listener];
    owner?.addEventListener(
      'abort',
      () => {
        this.removeEventListener('abort', listener);
      },
      { once: true },
    );
  }

  #abort(reason: unknown = reasonNamed('AbortError', 'the operation was aborted')): void {
    if (this.#aborted) return;
    this.#aborted = true;
    this.#reason = reason;
    const event: AbortNotice = { type: 'abort', target: this };
    for (const listener of this.#listeners) {
      if (this.#listeners.includes(listener)) notify(listener, event);
    }
    this.#listeners = [];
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
  for (const source of signals) {
    if (source.aborted) {
      controller.abort(source.reason);
      break;
    }
    source.addEventListener(
      'abort',
      () => {
        controller.abort(source.reason);
      },
      { once: true, signal: controller.signal },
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
