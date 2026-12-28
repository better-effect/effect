export const DONE: IteratorReturnResult<undefined> = Object.freeze({
  done: true,
  value: undefined,
});

export function start<T>(iterable: AsyncIterable<T>): AsyncIterator<T, unknown> {
  return iterable[Symbol.asyncIterator]();
}

export async function stop(iterator: AsyncIterator<unknown, unknown>): Promise<unknown> {
  return iterator.return?.();
}

export async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const iterator = start(source);
  const values: T[] = [];
  let result = await iterator.next();
  while (result.done !== true) {
    values.push(result.value);
    result = await iterator.next();
  }
  return values;
}

export async function* counting(limit: number, log: string[]): AsyncGenerator<number, undefined> {
  try {
    for (let value = 1; value <= limit; value += 1) {
      log.push(`pull ${String(value)}`);
      yield await Promise.resolve(value);
    }
  } finally {
    log.push('close');
  }
  return undefined;
}

export async function* held(
  gate: Promise<number>,
  onClose: () => void,
): AsyncGenerator<number, undefined> {
  try {
    yield await gate;
  } finally {
    onClose();
  }
  return undefined;
}

export interface Scripted {
  readonly source: AsyncIterable<number>;
  readonly closes: () => number;
}

export function scripted(
  next: () => Promise<IteratorResult<number, undefined>>,
  onReturn: () => Promise<IteratorResult<number, undefined>> = async () => Promise.resolve(DONE),
): Scripted {
  let closes = 0;
  const iterator: AsyncIterator<number, undefined> = {
    next,
    return: async () => {
      closes += 1;
      return onReturn();
    },
  };
  return { source: { [Symbol.asyncIterator]: () => iterator }, closes: () => closes };
}

export function chunks(
  begin: (controller: ReadableStreamDefaultController<number>) => void,
  onCancel: () => Promise<void> = async () => Promise.resolve(),
): ReadableStream<number> {
  const stream = new ReadableStream<number>({ start: begin, cancel: onCancel });
  Reflect.defineProperty(stream, Symbol.asyncIterator, { value: undefined });
  return stream;
}
