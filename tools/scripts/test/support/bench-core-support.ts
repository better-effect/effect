import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { op, run } from '@better-effect/core';
import { err, ok, panic } from '@better-effect/kernel';
import { BenchError } from '../../../../packages/tools/bench-core/src/index.ts';
import type {
  CoreRuntime,
  Measure,
  PairName,
  PairSamples,
  ReportFiles,
  Sample,
} from '../../../../packages/tools/bench-core/src/index.ts';

const reads = new WeakMap<object, Map<PropertyKey, number>>();

export const sample = (median: number, spread: number): Sample => ({ median, spread });

export const samples = (median: number): PairSamples => ({
  ours: sample(median, 0.01),
  baseline: sample(1, 0.01),
});

export function fake(script: Readonly<Record<PairName, readonly PairSamples[]>>): {
  readonly measure: Measure;
  readonly calls: PairName[];
} {
  const calls: PairName[] = [];
  const measure: Measure = async (pair) => {
    const list = script[pair];
    const seen = calls.filter((entry) => entry === pair).length;
    const next = list[Math.min(seen, list.length - 1)];
    calls.push(pair);
    const result =
      next === undefined
        ? err(new BenchError({ message: `no samples scripted for ${pair}` }))
        : ok(next);
    return await Promise.resolve(result);
  };
  return { measure, calls };
}

export const cleanFake = (): ReturnType<typeof fake> =>
  fake({ io: [samples(1.05)], loop: [samples(1.5)] });

export function faulty(
  good: number,
  others: readonly {
    readonly call: number;
    readonly result: { readonly kind: string; readonly value?: unknown };
  }[],
): { readonly core: CoreRuntime; readonly calls: () => number } {
  let count = 0;
  const fakeRun: CoreRuntime['run'] = new Proxy(run, {
    async apply() {
      count += 1;
      const result = await Promise.resolve(
        others.find((entry) => entry.call === count)?.result ?? { kind: 'ok', value: good },
      );
      return result;
    },
  });
  const core: CoreRuntime = {
    op,
    run: fakeRun,
  };
  return { core, calls: () => count };
}

export async function tempDirectory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'bench-core-'));
}

export async function removeDirectory(directory: string): Promise<void> {
  await rm(directory, { recursive: true, force: true });
}

export const readCount = (object: object, key: PropertyKey): number =>
  reads.get(object)?.get(key) ?? 0;

export function counted<T extends object>(object: T): T {
  const counts = new Map<PropertyKey, number>();
  const proxy = new Proxy(object, {
    get(target, key, receiver) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return Reflect.get(target, key, receiver);
    },
  });
  reads.set(proxy, counts);
  return proxy;
}

export function throwing<T extends object>(object: T, field: keyof T | '*'): T {
  return new Proxy(object, {
    get(target, key, receiver) {
      if (field === '*' || key === field) return panic(new Error('boom'));
      return Reflect.get(target, key, receiver);
    },
  });
}

export function changing<T extends object, K extends keyof T>(
  object: T,
  field: K,
  first: T[K],
  later: T[K],
): T {
  let count = 0;
  return new Proxy(object, {
    get(target, key, receiver) {
      if (key !== field) return Reflect.get(target, key, receiver);
      count += 1;
      return count === 1 ? first : later;
    },
  });
}

const realFiles: ReportFiles = {
  mkdtemp: async (prefix) => await mkdtemp(prefix),
  writeFile: async (file, data) => {
    await writeFile(file, data);
  },
  rename: async (from, to) => {
    await rename(from, to);
  },
  rm: async (file, options) => {
    await rm(file, options);
  },
};

export function failingFiles(failures: Partial<Record<keyof ReportFiles, Error>>): ReportFiles {
  return {
    ...realFiles,
    mkdtemp: async (prefix) => {
      if (failures.mkdtemp !== undefined) {
        await Promise.reject(failures.mkdtemp);
        return '';
      }
      return await realFiles.mkdtemp(prefix);
    },
    writeFile: async (file, data) => {
      if (failures.writeFile !== undefined) await Promise.reject(failures.writeFile);
      await realFiles.writeFile(file, data);
    },
    rename: async (from, to) => {
      if (failures.rename !== undefined) await Promise.reject(failures.rename);
      await realFiles.rename(from, to);
    },
    rm: async (file, options) => {
      if (failures.rm !== undefined) await Promise.reject(failures.rm);
      await realFiles.rm(file, options);
    },
  };
}

export function gated(step: keyof ReportFiles): {
  readonly files: ReportFiles;
  readonly reached: Promise<void>;
  readonly open: () => void;
} {
  let resume = (): void => undefined;
  let arrive = (): void => undefined;
  const reached = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const opened = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const wait = async (): Promise<void> => {
    arrive();
    await opened;
  };
  const files: ReportFiles = {
    mkdtemp: async (prefix) => {
      if (step === 'mkdtemp') await wait();
      return realFiles.mkdtemp(prefix);
    },
    writeFile: async (file, data) => {
      if (step === 'writeFile') await wait();
      return realFiles.writeFile(file, data);
    },
    rename: async (from, to) => {
      if (step === 'rename') await wait();
      return realFiles.rename(from, to);
    },
    rm: async (file, options) => {
      if (step === 'rm') await wait();
      return realFiles.rm(file, options);
    },
  };
  return { files, reached, open: resume };
}

export async function fileNames(directory: string): Promise<string[]> {
  return readdir(directory);
}

export async function textFile(file: string): Promise<string> {
  return readFile(file, 'utf8');
}

export const goodCore: CoreRuntime = {
  op,
  run,
};
