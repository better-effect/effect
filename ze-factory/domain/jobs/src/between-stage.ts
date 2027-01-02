import { op, settle, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { jobOf, oneLineOf } from '@better-effect/zf-job-contract';
import type { BetweenPasses, JobPlugin } from '@better-effect/zf-job-contract';
import { messageOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { beatLease } from './job-beat.ts';
import { holdsLease } from './job-kit.ts';
import type { JobMemory, JobPorts } from './job-kit.ts';
import type { LeaseSelf } from './job-lease.ts';
import { passPortsOf } from './pass-ports.ts';

const notCompleted = () => async () => Promise.resolve(NOT_COMPLETED);
const NOT_COMPLETED = Object.freeze({ kind: 'ok', value: false } as const);

const WHY_MAX = 200;
function caught<A>(
  ports: JobPorts,
  at: { readonly job: string; readonly step: string },
  call: () => A,
): A | undefined {
  const made = settleSync(call);
  if (made.kind === 'ok') return made.value;
  ports.log.event({
    event: 'job-between-failed',
    detail: { ...at, why: oneLineOf(messageOf(made), WHY_MAX) },
  });
  return undefined;
}

function betweenOf(
  ports: JobPorts,
  memory: JobMemory,
  plugin: JobPlugin | undefined,
): BetweenPasses | undefined {
  if (plugin?.between === undefined) return undefined;
  const known =
    memory.between.get(plugin.name) ??
    caught(ports, { job: plugin.name, step: 'between' }, () => plugin.between?.());
  if (known !== undefined) memory.between.set(plugin.name, known);
  return known;
}

export function noteUnheld(ports: JobPorts, memory: JobMemory): void {
  const now = ports.clock.now();
  const { slots } = ports.state.get();
  for (const plugin of ports.plugins) {
    const between = betweenOf(ports, memory, plugin);
    if (between === undefined) continue;
    if (slots.some((slot) => slot.role === plugin.name && holdsLease(slot, now))) continue;
    const { clock, log, signals, facts } = ports;
    caught(ports, { job: plugin.name, step: 'unheld' }, () => {
      between.unheld({ clock, log, signals, setup: { job: plugin.name, config: facts.config } });
    });
  }
}

export function betweenStage(
  ports: JobPorts,
  input: { readonly self: LeaseSelf; readonly memory: JobMemory },
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-between-stage')(async (ctx) => {
    const { self, memory } = input;
    const between = betweenOf(ports, memory, jobOf(ports.plugins, self.job));
    const work =
      between === undefined
        ? undefined
        : caught(ports, { job: self.job, step: 'next' }, () =>
            between.next(passPortsOf(ports, { self, completed: notCompleted })),
          );
    if (work === undefined) return;
    const lease = { self, memory: memory.lease, now: ports.clock.now(), force: true };
    const held = await ctx.use(beatLease(ports, lease));
    if (held.kind !== 'held') return;
    const ended = await ctx.use(
      settle(op<{ errors: StateError }>('job-between-work')(async (inner) => inner.use(work()))),
    );
    ctx.signal.throwIfAborted();
    if (ended.kind === 'failure') return ctx.fail(ended.error);
    if (ended.kind !== 'ok')
      ports.log.event({
        slot: self.slot,
        event: 'job-tick-failed',
        detail: { why: oneLineOf(messageOf(ended), WHY_MAX) },
      });
  });
}
