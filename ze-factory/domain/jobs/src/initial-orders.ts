import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { InitialOrder, JobPassPorts } from '@better-effect/zf-job-contract';
import { RUN_FILES, startedAtOf } from '@better-effect/zf-model';
import type { StateError, WorkOrder } from '@better-effect/zf-model';
import type { RunFolderPort } from '@better-effect/zf-ports';
import { parseWorkOrder } from '@better-effect/zf-work-order';
import type { JobPorts } from './job-kit.ts';

function fingerprint(
  runs: RunFolderPort,
  dir: string,
  order: WorkOrder,
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('initial-order-fingerprint')(async (ctx) => {
    const original = await ctx.use(runs.read(dir, RUN_FILES.orderText));
    if (original === undefined) return undefined;
    const hash = createHash('sha256').update(original);
    for (const input of order.inputs) {
      if (!input.path.startsWith(`${dir}/`)) return undefined;
      const name = input.path.slice(dir.length + 1);
      if (!/^[\w.-]+(?:\/[\w.-]+)*$/u.test(name) || name.split('/').includes('..'))
        return undefined;
      const content = await ctx.use(runs.read(dir, name));
      if (content === undefined) return undefined;
      hash.update(JSON.stringify([name, content]));
    }
    return hash.digest('hex');
  });
}
function refers(order: WorkOrder, threads: ReadonlySet<number>): boolean {
  return (
    order.round === 1 &&
    ['plan', 'red', 'green'].includes(order.state) &&
    (threads.has(order.issue.number) || (order.pull !== null && threads.has(order.pull.number)))
  );
}
export function initialOrdersIn(
  ports: JobPorts,
  input: { readonly runDir: string; readonly runId: string },
): NonNullable<JobPassPorts['initialOrders']> {
  const root = input.runDir.slice(0, input.runDir.length - input.runId.length);
  const { runs } = ports.files;
  return (threads, mayGoOn) =>
    op<{ errors: StateError }>('initial-orders')(async (ctx) => {
      const found: InitialOrder[] = [];
      const dirs = await ctx.use(runs.runDirs(root));
      for (const dir of dirs) {
        if (!mayGoOn()) break;
        const text = await ctx.use(runs.read(dir, RUN_FILES.order));
        if (text === undefined) continue;
        const order = parseWorkOrder(text);
        if (
          order?.runDir !== dir ||
          order.repository !== ports.facts.repository ||
          !refers(order, threads)
        )
          continue;
        const started = startedAtOf(order.runId);
        if (started === undefined) continue;
        const hash = await ctx.use(fingerprint(runs, dir, order));
        found.push(summary(order, started, hash));
      }
      return found.toSorted((a, b) =>
        a.started === b.started ? a.runId.localeCompare(b.runId) : a.started - b.started,
      );
    });
}

function summary(order: WorkOrder, started: number, hash: string | undefined): InitialOrder {
  return {
    runId: order.runId,
    started,
    stage: order.state,
    issue: order.issue.number,
    pull: order.pull?.number,
    revision: order.worktree?.baseSha ?? order.pull?.headSha ?? order.mainSha,
    model: order.model,
    vendor: order.vendor,
    fingerprint: hash,
  };
}
