import { op } from '@better-effect/kernel';
import type { Log, GateAsk, GateExecutor } from '@better-effect/zf-ports';

const SECOND_MS = 1000;

export interface OverflowInput {
  readonly ci: GateExecutor;
  readonly ciGates: readonly string[];
  readonly alwaysCi: readonly string[];
  readonly maxLocalWaitSeconds: number;
  readonly expectedWaitMs: (gate: string) => number;
  readonly backedOff: (now: number) => boolean;
  readonly log: Log;
}

type Item = Pick<GateAsk, 'stage' | 'issue'>;

function keyOf(item: Item): string {
  return `${item.stage}/${String(item.issue)}`;
}

export function overflowExecutor(input: OverflowInput): GateExecutor {
  const { ci, ciGates, alwaysCi, maxLocalWaitSeconds, log } = input;
  const sent = new Set<string>();
  return {
    run: (ask) =>
      op('overflow-gate')(async (ctx) => {
        if (!ciGates.includes(ask.gate)) return { kind: 'not-asked' };
        const waitS = input.expectedWaitMs(ask.gate) / SECOND_MS;
        const listed = alwaysCi.includes(ask.gate);
        const wanted = listed || waitS > maxLocalWaitSeconds;
        const refused = wanted && input.backedOff(ctx.now());
        const away = wanted && !refused;
        const why = listed ? 'listed' : 'wait';
        log.event({
          event: 'gate-placed',
          detail: {
            issue: ask.issue,
            gate: ask.gate,
            step: ask.step,
            where: away ? 'ci' : 'local',
            why: refused ? 'backed-off' : why,
            expectedWaitS: Math.round(waitS),
            maxLocalWaitS: maxLocalWaitSeconds,
          },
        });
        if (!away) return { kind: 'not-asked' };
        sent.add(keyOf(ask));
        return ctx.use(ci.run(ask));
      }),
    close: (item) =>
      op('overflow-close')(async (ctx) => {
        if (sent.delete(keyOf(item))) await ctx.use(ci.close(item));
      }),
  };
}
