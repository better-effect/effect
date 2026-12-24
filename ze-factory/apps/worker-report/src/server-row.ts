import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { defaultDirectory, serverLine, serverReport } from '@better-effect/tools-otel-report';
import { parseOptions } from './worker-report.ts';

export function workerServerRow(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  now: number,
): Op<string | undefined> {
  return op('worker-server-row')(async (ctx) => {
    const options = parseOptions(args);
    if (options === undefined || options.self || options.json || options.cost) return undefined;
    if (options.slot !== undefined || options.issue !== undefined) return undefined;
    const directory = options.directory ?? defaultDirectory(env);
    const server = await ctx.use(serverReport(directory, now - options.window));
    return server === undefined ? undefined : serverLine(server);
  });
}
