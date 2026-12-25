import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { linesOf } from '@better-effect/zf-harness-contract/otel';
import type { Setup } from './setup-context.ts';
import { NOT_FOUND_STATUS } from './setup-probes.ts';

const LOOPBACK: Readonly<RegExp> = Object.freeze(/^(127\.0\.0\.1|\[::1\]|::1):/);
const WHITESPACE: Readonly<RegExp> = Object.freeze(/\s+/);

function addressesOf(output: string, column: number, header: number): readonly string[] {
  const found = linesOf(output)
    .slice(header)
    .map((line) => line.trim().split(WHITESPACE)[column] ?? '');
  return [...new Set(found.filter((address) => address !== ''))].toSorted();
}

function listeners(setup: Setup, port: number): Op<readonly string[]> {
  return op('setup-otel-listeners')(async ({ signal }) => {
    await yieldNow();
    if (signal.aborted) return [];
    const lsof = setup.command('lsof', ['-nP', `-iTCP:${String(port)}`, '-sTCP:LISTEN']);
    if (lsof.status !== NOT_FOUND_STATUS) return addressesOf(lsof.stdout, 8, 1);
    return addressesOf(setup.command('ss', ['-Hltn', `sport = :${String(port)}`]).stdout, 3, 0);
  });
}

export function portProblem(setup: Setup, port: number): Op<string | undefined> {
  return op('setup-otel-port-problem')(async (ctx) => {
    const all = await ctx.use(listeners(setup, port));
    if (all.length === 0) return `port ${String(port)}: nothing listens`;
    return all.some((address) => !LOOPBACK.test(address))
      ? `port ${String(port)} listens beyond loopback: ${all.join(' ')}`
      : undefined;
  });
}
