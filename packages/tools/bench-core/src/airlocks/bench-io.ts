import {
  mkdtemp as createTempDir,
  readFile,
  rename as renameFile,
  rm as removeFile,
  writeFile as writeTextFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Bench } from 'tinybench';
import { airlock, airlockSync, err, ok, run as runOp } from '@better-effect/kernel';
import type { Airlock, Op, Result, SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { BenchError } from '../errors.ts';
import { IO_FILE_BYTES, IO_READS, IO_SAMPLES, LOOP_OPS, LOOP_SAMPLES } from '../model.ts';
import type {
  CoreRuntime,
  MainOptions,
  Measure,
  MeasureOptions,
  ReportFiles,
  TaskOutcome,
} from '../model.ts';
import {
  errorOf,
  invalidValue,
  isCoreOp,
  isCoreRun,
  isMeasure,
  isMkdtemp,
  isRename,
  isRm,
  isWriteFile,
} from '../supplied.ts';

const door: Airlock<BenchError> = Object.freeze(
  airlock({
    classify: (thrown) => new BenchError({ message: errorMessage(thrown), cause: thrown }),
    retryOnError: false,
  }),
);

export const reportFiles: ReportFiles = Object.freeze({
  mkdtemp: async (prefix: string) => await createTempDir(prefix),
  writeFile: async (file: string, data: string) => {
    await writeTextFile(file, data);
  },
  rename: async (from: string, to: string) => {
    await renameFile(from, to);
  },
  rm: async (file: string, options: { readonly recursive: boolean; readonly force: boolean }) => {
    await removeFile(file, options);
  },
});

export function readField(
  owner: string,
  object: object,
  name: string,
): SyncResult<unknown, BenchError> {
  return airlockSync(
    (): unknown => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- Reflect.get returns any in the standard library, then the branches narrow it.
      const value = Reflect.get(object, name);
      if (value === undefined || value === null) return value;
      if (typeof value === 'object' || typeof value === 'function') return value;
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
        return value;
      if (typeof value === 'bigint' || typeof value === 'symbol') return value;
      return undefined;
    },
    (thrown) =>
      new BenchError({
        message: `${owner}.${name}: reading it threw ${errorMessage(thrown)}; pass a plain object`,
        cause: thrown,
      }),
  );
}

export function readFunctionField<T>(
  owner: string,
  object: object,
  name: string,
  fix: string,
  guard: (value: unknown) => value is T,
): SyncResult<T, BenchError> {
  const field = readField(owner, object, name);
  if (field.kind !== 'ok')
    return err(errorOf(field) ?? new BenchError({ message: 'could not read supplied function' }));
  if (guard(field.value)) return ok(field.value);
  return err(
    new BenchError({
      message: `${owner}.${name} must be a function, got ${typeof field.value}; pass ${fix}`,
    }),
  );
}

export function readCountField(
  owner: string,
  object: object,
  name: string,
  fallback: number,
): SyncResult<number, BenchError> {
  const field = readField(owner, object, name);
  if (field.kind !== 'ok')
    return err(errorOf(field) ?? new BenchError({ message: 'could not read supplied count' }));
  if (field.value === undefined) return ok(fallback);
  if (typeof field.value === 'number' && Number.isSafeInteger(field.value) && field.value > 0) {
    return ok(field.value);
  }
  return err(
    new BenchError({
      message: `${owner}.${name} must be a positive whole number, got ${invalidValue(field.value)}; pass a count of 1 or more`,
    }),
  );
}

export function readTextField(
  owner: string,
  object: object,
  name: string,
  fallback: string,
): SyncResult<string, BenchError> {
  const field = readField(owner, object, name);
  if (field.kind !== 'ok')
    return err(errorOf(field) ?? new BenchError({ message: 'could not read supplied text' }));
  if (field.value === undefined) return ok(fallback);
  if (typeof field.value === 'string') return ok(field.value);
  return err(
    new BenchError({
      message: `${owner}.${name} must be a string, got ${typeof field.value}; pass a directory path`,
    }),
  );
}

export interface MeasureInputs {
  readonly runtime: CoreRuntime;
  readonly loopOps: number;
  readonly loopSamples: number;
  readonly ioReads: number;
  readonly ioSamples: number;
  readonly tmpRoot: string;
}

export function readMeasureInputs(options: MeasureOptions): SyncResult<MeasureInputs, BenchError> {
  const runtime = readRuntime(options);
  if (runtime.kind !== 'ok') return runtime;
  const settings = readMeasureSettings(options);
  if (settings.kind !== 'ok') return settings;
  return ok({ runtime: runtime.value, ...settings.value });
}

function readRuntime(options: MeasureOptions): SyncResult<CoreRuntime, BenchError> {
  const coreField = readField('MeasureOptions', options, 'core');
  if (coreField.kind !== 'ok')
    return err(errorOf(coreField) ?? new BenchError({ message: 'could not read core runtime' }));
  if (typeof coreField.value !== 'object' || coreField.value === null) {
    return err(
      new BenchError({
        message:
          'CoreRuntime.op: reading it threw Cannot convert undefined or null to object; pass a plain object',
      }),
    );
  }
  const op = readFunctionField(
    'CoreRuntime',
    coreField.value,
    'op',
    'the op of @better-effect/core',
    isCoreOp,
  );
  if (op.kind !== 'ok') return op;
  const run = readFunctionField(
    'CoreRuntime',
    coreField.value,
    'run',
    'the run of @better-effect/core',
    isCoreRun,
  );
  if (run.kind !== 'ok') return run;
  return ok({ op: op.value, run: run.value });
}

interface MeasureSettings {
  readonly loopOps: number;
  readonly loopSamples: number;
  readonly ioReads: number;
  readonly ioSamples: number;
  readonly tmpRoot: string;
}

function readMeasureSettings(options: MeasureOptions): SyncResult<MeasureSettings, BenchError> {
  const loopOps = readCountField('MeasureOptions', options, 'loopOps', LOOP_OPS);
  if (loopOps.kind !== 'ok') return loopOps;
  const loopSamples = readCountField('MeasureOptions', options, 'loopSamples', LOOP_SAMPLES);
  if (loopSamples.kind !== 'ok') return loopSamples;
  const ioReads = readCountField('MeasureOptions', options, 'ioReads', IO_READS);
  if (ioReads.kind !== 'ok') return ioReads;
  const ioSamples = readCountField('MeasureOptions', options, 'ioSamples', IO_SAMPLES);
  if (ioSamples.kind !== 'ok') return ioSamples;
  const tmpRoot = readTextField('MeasureOptions', options, 'tmpRoot', tmpdir());
  if (tmpRoot.kind !== 'ok') return tmpRoot;
  return ok({
    loopOps: loopOps.value,
    loopSamples: loopSamples.value,
    ioReads: ioReads.value,
    ioSamples: ioSamples.value,
    tmpRoot: tmpRoot.value,
  });
}

export interface MainInputs {
  readonly measure: Measure;
  readonly files?: ReportFiles;
}

export function readMainInputs(
  options: MainOptions,
  needsFiles: boolean,
): SyncResult<MainInputs, BenchError> {
  const measure = readFunctionField('MainOptions', options, 'measure', 'a measure', isMeasure);
  if (measure.kind !== 'ok') return measure;
  if (!needsFiles) return ok({ measure: measure.value });
  const filesField = readField('MainOptions', options, 'files');
  if (filesField.kind !== 'ok')
    return err(errorOf(filesField) ?? new BenchError({ message: 'could not read report files' }));
  return readFiles(measure.value, filesField.value);
}

function readFiles(measure: Measure, files: unknown): SyncResult<MainInputs, BenchError> {
  if (files === undefined) return ok({ measure, files: reportFiles });
  if (typeof files !== 'object' || files === null) {
    return err(
      new BenchError({
        message:
          'ReportFiles.mkdtemp: reading it threw Cannot convert undefined or null to object; pass a plain object',
      }),
    );
  }
  const mkdtemp = readFunctionField(
    'ReportFiles',
    files,
    'mkdtemp',
    'the mkdtemp of node:fs/promises',
    isMkdtemp,
  );
  if (mkdtemp.kind !== 'ok') return mkdtemp;
  const writeFile = readFunctionField(
    'ReportFiles',
    files,
    'writeFile',
    'the writeFile of node:fs/promises',
    isWriteFile,
  );
  if (writeFile.kind !== 'ok') return writeFile;
  const rename = readFunctionField(
    'ReportFiles',
    files,
    'rename',
    'the rename of node:fs/promises',
    isRename,
  );
  if (rename.kind !== 'ok') return rename;
  const rm = readFunctionField('ReportFiles', files, 'rm', 'the rm of node:fs/promises', isRm);
  if (rm.kind !== 'ok') return rm;
  return ok({
    measure,
    files: {
      mkdtemp: mkdtemp.value,
      writeFile: writeFile.value,
      rename: rename.value,
      rm: rm.value,
    },
  });
}

export async function makeIoFile(
  root: string,
): Promise<Result<{ readonly directory: string; readonly file: string }, BenchError>> {
  const made = await runOp(door(async () => createTempDir(join(root, 'bench-core-'))));
  if (made.kind !== 'ok') return made;
  const file = join(made.value, 'input.bin');
  const written = await runOp(door(async () => writeTextFile(file, Buffer.alloc(IO_FILE_BYTES))));
  const writeError = errorOf(written);
  if (writeError === undefined) return ok({ directory: made.value, file });
  const removed = await runOp(
    door(async () => removeFile(made.value, { recursive: true, force: true })),
  );
  const removeError = errorOf(removed);
  if (removeError === undefined) return err(writeError);
  return err(
    new BenchError({
      message: `${writeError.message}; also remove ${made.value} by hand (${removeError.message})`,
      cause: writeError,
    }),
  );
}

export async function readBytes(
  file: string,
  signal: AbortSignal,
): Promise<Result<number, BenchError>> {
  const result = await runOp(door(async () => (await readFile(file, { signal })).byteLength));
  if (result.kind === 'ok') return ok(result.value);
  return err(errorOf(result) ?? new BenchError({ message: 'could not read the benchmark file' }));
}

export function readBytesOp(makeOp: CoreRuntime['op'], file: string): Op<number> {
  return makeOp('bench-read')(async ({ signal }) => {
    const result = await readBytes(file, signal);
    return result.kind === 'ok' ? result.value : 0;
  });
}

export async function removeIoDirectory(directory: string): Promise<Result<void, BenchError>> {
  return await runOp(door(async () => removeFile(directory, { recursive: true, force: true })));
}

export async function runFileCall<A>(call: () => Promise<A>): Promise<Result<A, BenchError>> {
  return await runOp(door(call));
}

export async function runBench(
  samples: number,
  baseline: () => Promise<void>,
  ours: () => Promise<void>,
  signal: AbortSignal,
): Promise<Result<readonly TaskOutcome[], BenchError>> {
  return await runOp(
    door(async () => {
      const bench = new Bench({ iterations: samples, time: 0, warmupIterations: 1, warmupTime: 0 });
      // eslint-disable-next-line @better-effect/forward-signal -- Tinybench FnOptions has no signal field; the task closure captures the run signal.
      bench.add('baseline', baseline);
      // eslint-disable-next-line @better-effect/forward-signal -- Tinybench FnOptions has no signal field; the task closure captures the run signal.
      bench.add('ours', ours);
      await bench.run();
      return bench.results.map((result): TaskOutcome => {
        if (result.state === 'errored') return { state: result.state, error: result.error };
        if ('latency' in result) {
          return {
            state: result.state,
            latency: {
              p50: result.latency.p50,
              mean: result.latency.mean,
              sd: result.latency.sd,
            },
          };
        }
        return { state: result.state };
      });
    }),
    {},
    { signal },
  );
}
