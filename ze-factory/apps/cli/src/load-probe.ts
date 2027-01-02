import { pathToFileURL } from 'node:url';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ranOf } from '@better-effect/zf-ports';
import type { Exec } from '@better-effect/zf-ports';
import type { Command } from './process-targets.ts';

export const TEXT_LIMIT = 1500;
const LOAD_LIMIT_MS = 60_000;

export function loadProblem(exec: Exec, entry: Command): Op<string | undefined> {
  return op('probe-module')(async (ctx) => {
    const [command, ...args] = entry;
    const url = pathToFileURL(args.pop() ?? '').href;
    args.push('--input-type=module', '--eval', `await import(${JSON.stringify(url)})`);
    const ran = await ctx.use(ranOf(exec({ command, args, timeout: LOAD_LIMIT_MS })));
    if (ran.kind === 'ran' && ran.output.code === 0) return undefined;
    const text = ran.kind === 'ran' ? ran.output.stderr : ran.text;
    return text.trim().slice(0, TEXT_LIMIT);
  });
}
