import { err, ok } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { SafeRead } from '@better-effect/zf-ports';
import type { RunFiles } from '../run-files.ts';

export function settled<A, E>(result: OpResult<A, E>): Op<A, E> {
  return async (): Promise<OpResult<A, E>> => Promise.resolve(result);
}

export function recorded(): Op<void, StateError> {
  return settled(ok(undefined));
}

export interface MemoryFolder extends RunFiles {
  readonly texts: Map<string, string>;
  readonly times: Map<string, number>;
  readonly calls: string[];
  readonly ignored: (readonly string[])[];
  failNext: (method: keyof RunFiles) => void;
}

function fault(method: string, path: string): StateError {
  return new StateError({
    message: `fake ${method} failed: ${path}`,
    file: path,
    problems: [method],
  });
}

export function memoryFolder(seed: Readonly<Record<string, string>> = {}): MemoryFolder {
  const texts = new Map<string, string>(Object.entries(seed));
  const times = new Map<string, number>();
  const calls: string[] = [];
  const ignored: (readonly string[])[] = [];
  const planned = new Set<string>();
  let tick = 0;
  const touch = (path: string): void => {
    tick += 1;
    times.set(path, tick);
  };
  const act =
    <A>(method: keyof RunFiles, path: string, run: () => A): Op<A, StateError> =>
    async (): Promise<OpResult<A, StateError>> => {
      calls.push(`${method} ${path}`);
      if (planned.delete(method)) return Promise.resolve(err(fault(method, path)));
      return Promise.resolve(ok(run()));
    };
  const under = (dir: string): string[] =>
    [...texts.keys()].filter((key) => key.startsWith(`${dir}/`));
  return {
    texts,
    times,
    calls,
    ignored,
    failNext: (method) => {
      planned.add(method);
    },
    list: (dir) =>
      act('list', dir, () => [
        ...new Set(under(dir).map((key) => key.slice(dir.length + 1).split('/')[0] ?? '')),
      ]),
    exists: (path) => act('exists', path, () => texts.has(path) || under(path).length > 0),
    readText: (path) => act('readText', path, () => texts.get(path)),
    readSafe: (path, maxBytes) =>
      act<SafeRead>('readSafe', path, () => {
        const text = texts.get(path);
        if (text === undefined) return { kind: 'missing' };
        const size = Buffer.byteLength(text, 'utf8');
        return size > maxBytes
          ? { kind: 'refused', why: 'too-large' }
          : { kind: 'text', text, size };
      }),
    writeText: (path, text) =>
      act('writeText', path, () => {
        texts.set(path, text);
        touch(path);
      }),
    appendText: (path, text) =>
      act('appendText', path, () => {
        texts.set(path, `${texts.get(path) ?? ''}${text}`);
        touch(path);
      }),
    remove: (path) =>
      act('remove', path, () => {
        texts.delete(path);
        for (const key of under(path)) texts.delete(key);
      }),
    rename: (from, to) =>
      act('rename', from, () => {
        const text = texts.get(from);
        if (text === undefined) return;
        texts.delete(from);
        texts.set(to, text);
        touch(to);
      }),
    newestChange: (dir, ignore = []) =>
      act('newestChange', dir, () => {
        ignored.push(ignore);
        const kept = under(dir).filter(
          (key) => !ignore.includes(key.slice(dir.length + 1).split('/')[0] ?? ''),
        );
        const stamps = kept.map((key) => times.get(key) ?? 0);
        return stamps.length === 0 ? undefined : Math.max(...stamps);
      }),
    modifiedAt: (path) =>
      act('modifiedAt', path, () => (texts.has(path) ? (times.get(path) ?? 0) : undefined)),
  };
}
