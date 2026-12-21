import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { gatePassStore } from '@better-effect/zf-gates';
import { attempt, homeOf } from '@better-effect/zf-model';
import type { GateRuntime } from './finish-types.ts';
import type { WiringContext } from './loop-context.ts';
import { runFilesFor } from './wiring-deps.ts';

export const GATE_PASS_FILE = 'gate-passes.json';

function treeOf(c: WiringContext, startSha: string, file: string): Op<string | undefined> {
  return op('wiring-runner-tree')(async (ctx) => {
    const tree = await ctx.use(attempt(c.git.revParse(`${startSha}:${file}`, c.plan.mainClone)));
    return tree.kind === 'ok' && tree.value !== undefined ? `${file}=${tree.value}` : undefined;
  });
}

function fingerprintOf(c: WiringContext): Op<string | undefined> {
  return op('wiring-runner-fingerprint')(async (ctx) => {
    const { startSha } = c.cell.get();
    if (startSha === '' || !c.memory.cleanAtStart) return undefined;
    const lines: string[] = [];
    for (const file of c.plan.config.selfPaths) {
      const line = await ctx.use(treeOf(c, startSha, file));
      if (line === undefined) return undefined;
      lines.push(line);
    }
    return lines.length === 0 ? undefined : lines.join('\n');
  });
}

export function runnerOf(c: WiringContext): () => Op<string | undefined> {
  let known: { readonly value: string | undefined } | undefined;
  return () =>
    op('wiring-runner')(async (ctx) => {
      if (known !== undefined) return known.value;
      const value = await ctx.use(fingerprintOf(c));
      known = { value };
      return value;
    });
}

export function gatingOf(c: WiringContext): GateRuntime {
  return {
    queue: c.heavy,
    passes: gatePassStore(
      runFilesFor(c),
      path.join(homeOf(c.deps.env, c.deps.host.userHome), GATE_PASS_FILE),
    ),
    runner: runnerOf(c),
  };
}
