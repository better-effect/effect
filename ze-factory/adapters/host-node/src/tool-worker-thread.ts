import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { workerData } from 'node:worker_threads';
import { panic } from '@better-effect/kernel';
import { isFunction, isString } from '@better-effect/kernel/guards';
import { writeAll } from './airlocks/write-all.ts';

type Told = (error?: Error | null) => void;

function writerOf(fd: number): typeof process.stdout.write {
  return (chunk: string | Uint8Array, encoding?: BufferEncoding | Told, done?: Told): boolean => {
    const bytes = isString(chunk)
      ? Buffer.from(chunk, isString(encoding) ? encoding : 'utf8')
      : chunk;
    const wrote = writeAll(fd, bytes);
    if (wrote.kind !== 'ok') return panic(wrote);
    const told = isFunction(encoding) ? encoding : done;
    if (told !== undefined) process.nextTick(told);
    return true;
  };
}

async function start(entry: string): Promise<unknown> {
  process.stdout.write = writerOf(1);
  process.stderr.write = writerOf(2);
  process.argv[1] = entry;
  return import(pathToFileURL(entry).href);
}

Object.freeze({ started: start(String(workerData)) });
