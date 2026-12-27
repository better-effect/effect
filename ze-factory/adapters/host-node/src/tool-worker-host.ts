import process from 'node:process';
import { createInterface } from 'node:readline';
import { Worker } from 'node:worker_threads';
import { op, panic, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { writeAll } from './airlocks/write-all.ts';

const STDOUT = 1;
const STDERR = 2;
const NO_TREE = '/';

interface HostJob {
  readonly mark: string;
  readonly entry: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Record<string, string>;
}

function jobOf(line: string): HostJob | undefined {
  const parsed = parseJson(line);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { mark, entry, args, cwd, env } = parsed.value;
  if (!isString(mark) || !isString(entry) || !isString(cwd)) return undefined;
  if (!isArray(args) || !args.every(isString) || !isRecord(env)) return undefined;
  const pairs = Object.entries(env).map(([name, value]) => [name, String(value)] as const);
  return { mark, entry, args, cwd, env: Object.fromEntries(pairs) };
}

function tell(fd: number, text: string): Op<void> {
  return op('tell')(async () => {
    const wrote = writeAll(fd, Buffer.from(text));
    return Promise.resolve(wrote.kind === 'ok' ? undefined : panic(wrote));
  });
}

function threadCode(job: HostJob): Op<number> {
  return op('tool-thread')(async (ctx) => {
    const over = Promise.withResolvers<number>();
    process.chdir(job.cwd);
    const thread = new Worker(new URL('tool-worker-thread.ts', import.meta.url), {
      argv: [...job.args],
      env: job.env,
      workerData: job.entry,
    });
    let broken = '';
    thread.once('error', (error) => {
      broken = `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`;
    });
    thread.once('exit', over.resolve);
    const code = await over.promise;
    process.chdir(NO_TREE);
    await ctx.use(tell(STDERR, broken));
    return code;
  });
}

runMain(
  op('tool-worker-host')(async (ctx) => {
    for await (const line of createInterface({ input: process.stdin })) {
      const job = jobOf(line);
      if (job === undefined) return;
      const code = await ctx.use(threadCode(job));
      const end = `${job.mark} ${String(code)} ${String(process.memoryUsage.rss())}\n`;
      await ctx.use(tell(STDERR, end));
      await ctx.use(tell(STDOUT, end));
    }
  }),
);
