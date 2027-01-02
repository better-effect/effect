import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import { traceText } from '@better-effect/zf-job-contract';
import { tried } from '@better-effect/zf-model';
import { causeIn, isFailed } from './runs.ts';
import type { CountedRun } from './runs.ts';
import type { Hit } from './hits.ts';

export const CAUSE_NOT_READ = 'not read: the trace note on the wip branch cannot be read';
export const NEWER_NOT_READ = 'of an older run, a newer cause was not read: ';

type GitPorts = Pick<JobPassPorts, 'git'>;
type FetchOnce = () => Op<void>;

function matchesRun(text: string, run: CountedRun): boolean {
  const [header = ''] = text.split(/\r?\n/u, 1);
  if (!header.startsWith('TRACE ')) return false;
  return header.split(/\s+/u).every((word) => {
    if (word.startsWith('run=')) return word === `run=${run.run}`;
    if (word.startsWith('stage=')) return word === `stage=${run.stage}`;
    return !word.startsWith('outcome=') || word === `outcome=${run.outcome}`;
  });
}

function keptCause(ports: GitPorts, run: CountedRun, fetchOnce: FetchOnce): Op<string | undefined> {
  return op('heal-kept-cause')(async (ctx) => {
    const { cause, note } = run;
    if (cause !== '' || !isFailed(run)) return cause;
    if (typeof note !== 'string') return undefined;
    const lines = note.split('\n');
    if (
      !lines.some((line) => line.startsWith('wip: ')) ||
      lines.some((line) => line.startsWith('wip file not kept: trace.md '))
    )
      return '';
    await ctx.use(fetchOnce());
    const text = await ctx.use(traceText(ports, { body: note }));
    return text !== undefined && matchesRun(text, run) ? causeIn(text) : undefined;
  });
}

function causeOf(ports: GitPorts, hit: Hit, fetchOnce: FetchOnce): Op<string> {
  return op('heal-cause')(async (ctx) => {
    let lost = false;
    for (const run of hit.runs) {
      const cause = await ctx.use(keptCause(ports, run, fetchOnce));
      if (cause === undefined) lost = true;
      else if (cause !== '') return lost ? `${NEWER_NOT_READ}${cause}` : cause;
    }
    if (!lost) return hit.cause;
    return hit.cause === '' ? CAUSE_NOT_READ : `${NEWER_NOT_READ}${hit.cause}`;
  });
}

export function withCauses(ports: GitPorts, hits: readonly Hit[]): Op<readonly Hit[]> {
  return op('heal-causes')(async (ctx) => {
    let fetched = false;
    const fetchOnce: FetchOnce = () =>
      op('heal-fetch-traces')(async (inner) => {
        if (fetched) return;
        fetched = true;
        await inner.use(tried(ports.git.fetch()));
      });
    const found: Hit[] = [];
    for (const hit of hits)
      found.push({ ...hit, cause: await ctx.use(causeOf(ports, hit, fetchOnce)) });
    return found;
  });
}
