import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { adoptAhead } from '@better-effect/zf-worktrees';
import type { AdoptAsk, AheadTaken } from '@better-effect/zf-worktrees';
import type { StateError } from '@better-effect/zf-model';
import { dropEntry, say } from './ahead-pass.ts';
import type { AdoptPorts } from './ahead-pass.ts';
import type { AheadEntry, AheadMemory } from './ahead-state.ts';

const ADOPT_POLL_MS = 1000;

function none(why: string): AheadTaken {
  return { kind: 'none', why };
}

function waitMade(
  ports: AdoptPorts,
  memory: AheadMemory,
  input: { readonly entry: AheadEntry; readonly ask: AdoptAsk },
): Op<void> {
  const { entry, ask } = input;
  return op('ahead-wait-made')(async () => {
    entry.urgent = true;
    while (memory.entries.get(entry.issue) === entry && entry.status === 'making') {
      if (ask.signal.aborted) return;
      await ports.sleep(ADOPT_POLL_MS);
    }
  });
}

function takeReady(
  ports: AdoptPorts,
  memory: AheadMemory,
  input: {
    readonly entry: AheadEntry;
    readonly ask: AdoptAsk;
    readonly path: string;
    readonly sha: string;
  },
): Op<AheadTaken, StateError> {
  const { entry, ask } = input;
  return op<{ errors: StateError }>('ahead-take-ready')(async (ctx) => {
    entry.status = 'adopting';
    const taken = await ctx.use(
      adoptAhead(ports.git, ports.lock, {
        path: input.path,
        name: input.path.slice(input.path.lastIndexOf('/') + 1),
        branch: ask.branch,
        mark: entry.mark,
        instance: ports.instance,
        runId: ask.runId,
        preparedSha: input.sha,
        ...(ask.holdHead === undefined ? {} : { holdHead: ask.holdHead }),
        record: ask.record,
      }),
    );
    memory.entries.delete(entry.issue);
    if (taken.kind === 'none') {
      say(ports, 'ahead-adopt-refused', { issue: entry.issue, why: taken.why });
      await ctx.use(dropEntry(ports, memory, entry, `adoption refused: ${taken.why}`));
    }
    if (taken.kind === 'made') {
      say(ports, 'ahead-adopted', {
        issue: entry.issue,
        state: entry.state,
        path: input.path,
        fresh: taken.fresh ? 1 : 0,
        ageMs: ports.now() - entry.since,
      });
    }
    if (taken.kind !== 'made' || entry.room === undefined) return taken;
    return { ...taken, made: { ...taken.made, room: entry.room } };
  });
}

export function adoptFor(
  ports: AdoptPorts,
  memory: AheadMemory,
): (ask: AdoptAsk) => Op<AheadTaken, StateError> {
  return (ask) =>
    op<{ errors: StateError }>('ahead-adopt')(async (ctx) => {
      const found = memory.entries.get(ask.issue);
      if (found?.state !== ask.state) return none('no ahead tree');
      if (found.status === 'making') await ctx.use(waitMade(ports, memory, { entry: found, ask }));
      const entry = memory.entries.get(ask.issue);
      const { path, sha } = found;
      if (entry !== found || entry.status !== 'ready' || path === undefined || sha === undefined) {
        return none('the ahead tree is not ready');
      }
      if (entry.branch !== ask.branch) {
        await ctx.use(dropEntry(ports, memory, entry, 'another branch'));
        return none('the ahead tree is on another branch');
      }
      return ctx.use(takeReady(ports, memory, { entry, ask, path, sha }));
    });
}
