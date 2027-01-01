import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { issueOfPull, pullLinkOf } from '@better-effect/tools-pick';
import { processLayoutOf } from '@better-effect/tools-process-docs';
import type {
  JobFault,
  JobPass,
  JobPassPorts,
  JobPlugin,
  PassPlan,
} from '@better-effect/zf-job-contract';
import { tried } from '@better-effect/zf-model';
import type { Board, BoardPull, TrackerComment } from '@better-effect/zf-model';
import { limitOf } from '@better-effect/zf-process-rules';
import { adoptIssue } from './adopt.ts';
import { linkPull, showsClosing } from './link.ts';
import { sayLost } from './lost-pull.ts';
import { moveOf } from './move.ts';
import type { Move } from './move.ts';
import { failedCheckOf, pullFactsOf, stageOf } from './pull-facts.ts';
import type { PullFacts, PullFactsInput } from './pull-facts.ts';
import { countsOf, pullListOf, summaryOf } from './pull-list.ts';
import { returnItem } from './return-item.ts';
import { updateBranches } from './update.ts';
import { visibleLines } from './visible.ts';

const MOVES_PER_PASS = 10;
const RIGHT = 'return-code-review';
const STALE_DEFAULT_MS = 7_200_000;
const WALK = Object.freeze(['code-review', 'red-review', 'plan-review', 'plan']);
const PLAN_STAGES = Object.freeze(['plan', 'plan-review']);

interface Seen {
  readonly board: Board;
  readonly mainSha: string | undefined;
  readonly staleMs: number;
}

function visibleLink(body: string, open: (n: number) => boolean): PullFacts['link'] {
  const raw = pullLinkOf(body, open);
  if (raw.kind !== 'no-issue' || !body.includes('<!--')) return raw;
  const visible = pullLinkOf(visibleLines(body).join('\n'), open);
  return visible.kind === 'linked' && showsClosing(body, visible.issue) ? visible : raw;
}

function walkOf(board: Board): readonly BoardPull[] {
  const rank = (pull: BoardPull): number => {
    const link = visibleLink(pull.body, () => true);
    const issue =
      link.kind === 'linked' && showsClosing(pull.body, link.issue) ? link.issue : undefined;
    const labels = board.issues.find((found) => found.number === issue)?.labels ?? [];
    const at = WALK.indexOf(stageOf(labels) ?? '');
    return at === -1 ? WALK.length : at;
  };
  return board.pulls
    .map((pull) => ({ pull, order: rank(pull) }))
    .toSorted((a, b) => a.order - b.order)
    .map(({ pull }) => pull);
}

function commentsFor(
  ports: JobPassPorts,
  issue: number | undefined,
  needed: boolean,
): Op<readonly TrackerComment[] | undefined, JobFault> {
  return op<{ errors: JobFault }>('pr-care-comments')(
    async (ctx): Promise<readonly TrackerComment[] | undefined> => {
      if (issue === undefined || !needed) return [];
      const read = await ctx.use(tried(ports.tracker.comments(issue)));
      return read.ok ? read.value : undefined;
    },
  );
}

interface Merged {
  readonly merge: PullFactsInput['merge'];
  readonly files: PullFactsInput['files'];
}

function mergedOf(ports: JobPassPorts, baseRef: string, head: string): Op<Merged, JobFault> {
  return op<{ errors: JobFault }>('pr-care-merged')(async (ctx): Promise<Merged> => {
    const checked = await ctx.use(tried(ports.git.mergeCheck(baseRef, head)));
    if (!checked.ok) return { merge: undefined, files: undefined };
    const merge = checked.value;
    const listed = await ctx.use(tried(ports.git.changedFiles(baseRef, merge.tree, [])));
    return { merge, files: listed.ok ? listed.value : undefined };
  });
}

function checksOf(
  ports: JobPassPorts,
  pull: BoardPull,
  stage: string | undefined,
): Op<PullFactsInput['checks'], JobFault> {
  return op<{ errors: JobFault }>('pr-care-checks')(
    async (ctx): Promise<PullFactsInput['checks']> => {
      if (!PLAN_STAGES.includes(stage ?? '') || pull.signals?.failed === false) return [];
      const read = await ctx.use(tried(ports.tracker.pull(pull.number)));
      return read.ok ? read.value.checks : undefined;
    },
  );
}

function hasMorePulls(board: Board, issue: number | undefined): boolean {
  return (
    issue !== undefined && board.pulls.filter((pull) => issueOfPull(pull) === issue).length > 1
  );
}

function factsFor(ports: JobPassPorts, pull: BoardPull, seen: Seen): Op<PullFacts, JobFault> {
  return op<{ errors: JobFault }>('pr-care-facts')(async (ctx): Promise<PullFacts> => {
    const { baseRef } = ports.state();
    const open = new Map(seen.board.issues.map((issue) => [issue.number, issue]));
    const link = visibleLink(pull.body, (number) => open.has(number));
    const issue =
      link.kind === 'linked' && showsClosing(pull.body, link.issue)
        ? open.get(link.issue)
        : undefined;
    const { merge, files } = await ctx.use(mergedOf(ports, baseRef, pull.headSha));
    const checks = await ctx.use(checksOf(ports, pull, stageOf(issue?.labels ?? [])));
    const broken = merge?.kind === 'conflict' || failedCheckOf(checks ?? []) !== undefined;
    const comments = await ctx.use(commentsFor(ports, issue?.number, broken));
    return pullFactsOf({
      pull,
      issue,
      morePulls: hasMorePulls(seen.board, issue?.number),
      link,
      files,
      layout: processLayoutOf(ports.setup.config),
      merge,
      mainSha: seen.mainSha,
      checks,
      comments,
      claimRefs: seen.board.claimRefs,
      baseRef,
      now: ports.clock.now(),
    });
  });
}

function aged(ports: JobPassPorts, facts: PullFacts, staleMs: number): PullFacts {
  const since = facts.since === undefined ? Number.NaN : Date.parse(facts.since);
  return ports.clock.now() - since > staleMs
    ? { ...facts, facts: [...facts.facts, 'stale'] }
    : facts;
}

function unread(facts: PullFacts): PullFacts {
  return facts.facts.includes('not-read')
    ? facts
    : { ...facts, facts: [...facts.facts, 'not-read'] };
}

function mayDo(ports: JobPassPorts, move: Move): boolean {
  return move.row !== 'code-conflict' || ports.setup.may(RIGHT);
}

function isLost({ link, process, input }: PullFacts): boolean {
  const { body } = input.pull;
  if (link.kind === 'not-open' && !showsClosing(body, link.issue)) return false;
  if (link.kind === 'other-form' && body.includes('<!--')) {
    const visible = pullLinkOf(visibleLines(body).join('\n'), () => true);
    if (visible.kind !== 'other-form') return false;
  }
  return (
    link.kind !== 'linked' &&
    !process &&
    input.pull.sameRepository &&
    !input.pull.branch.startsWith('sync/')
  );
}

interface Acted {
  readonly facts: PullFacts;
  readonly moved: boolean;
  readonly spent: boolean;
  readonly linked: boolean;
  readonly adopted: boolean;
}

function moved(
  ports: JobPassPorts,
  facts: PullFacts,
  moves: number,
): Op<{ readonly facts: PullFacts; readonly moved: boolean; readonly spent: boolean }, JobFault> {
  return op<{ errors: JobFault }>('pr-care-move')(async (ctx) => {
    const move = moveOf(facts);
    if (move === undefined || moves >= MOVES_PER_PASS || !mayDo(ports, move)) {
      return { facts, moved: false, spent: false };
    }
    const done = await ctx.use(tried(returnItem(ports, move, facts)));
    if (!done.ok) return { facts: unread(facts), moved: false, spent: false };
    return {
      facts: done.value === 'uncertain' ? unread(facts) : facts,
      moved: done.value === 'moved',
      spent: done.value !== 'changed',
    };
  });
}

function linked(
  ports: JobPassPorts,
  facts: PullFacts,
  board: Board,
): Op<{ readonly facts: PullFacts; readonly linked: boolean }, JobFault> {
  return op<{ errors: JobFault }>('pr-care-linked')(async (ctx) => {
    const isOpen = (number: number): boolean => board.issues.some((i) => i.number === number);
    const { body } = facts.input.pull;
    if (
      facts.link.kind === 'no-issue' &&
      body.includes('<!--') &&
      /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)\b/iu.test(body)
    )
      return { facts, linked: false };
    const done = await ctx.use(tried(linkPull(ports, facts, isOpen)));
    if (!done.ok) return { facts: unread(facts), linked: false };
    if (done.value === 'linked' || !isLost(facts)) {
      return { facts, linked: done.value === 'linked' };
    }
    const said = await ctx.use(tried(sayLost(ports, facts)));
    return { facts: said.ok ? facts : unread(facts), linked: false };
  });
}

function withFact(facts: PullFacts, fact: PullFacts['facts'][number]): PullFacts {
  return { ...facts, facts: [...facts.facts, fact] };
}

function adopted(
  ports: JobPassPorts,
  facts: PullFacts,
): Op<{ readonly facts: PullFacts; readonly adopted: boolean }, JobFault> {
  return op<{ errors: JobFault }>('pr-care-adopted')(async (ctx) => {
    const done = await ctx.use(tried(adoptIssue(ports, facts)));
    if (!done.ok) return { facts: unread(facts), adopted: false };
    if (done.value === 'for-a-person') {
      return { facts: withFact(facts, 'for-a-person'), adopted: false };
    }
    return { facts, adopted: done.value === 'adopted' };
  });
}

function acted(
  ports: JobPassPorts,
  facts: PullFacts,
  { moves, board }: { readonly moves: number; readonly board: Board },
): Op<Acted, JobFault> {
  return op<{ errors: JobFault }>('pr-care-act')(async (ctx): Promise<Acted> => {
    const returned = await ctx.use(moved(ports, facts, moves));
    const link = await ctx.use(linked(ports, returned.facts, board));
    const adoption = await ctx.use(adopted(ports, link.facts));
    return {
      facts: adoption.facts,
      moved: returned.moved,
      spent: returned.spent,
      linked: link.linked,
      adopted: adoption.adopted,
    };
  });
}

function prCarePass(ports: JobPassPorts, pass: JobPass): Op<PassPlan, JobFault> {
  return op<{ errors: JobFault }>('pr-care-pass')(async (ctx): Promise<PassPlan> => {
    const { board } = await ctx.use(ports.board(ports.clock.now()));
    await ctx.use(ports.git.fetch());
    const mainSha = await ctx.use(ports.git.revParse(ports.state().baseRef));
    const limit = limitOf(ports.setup.limitsText, 'stale-pr');
    const staleMs = limit.kind === 'valid' ? limit.value : STALE_DEFAULT_MS;
    const seen: Seen = { board, mainSha, staleMs };
    const walk = walkOf(board);
    const read: PullFacts[] = [];
    let returned = 0;
    let moves = 0;
    let links = 0;
    let adoptions = 0;
    for (const pull of walk) {
      if (!pass.mayGoOn()) break;
      const facts = await ctx.use(factsFor(ports, pull, seen));
      const done = await ctx.use(acted(ports, aged(ports, facts, staleMs), { moves, board }));
      moves += done.spent ? 1 : 0;
      returned += done.moved ? 1 : 0;
      links += done.linked ? 1 : 0;
      adoptions += done.adopted ? 1 : 0;
      read.push(done.facts);
    }
    const { updated, notRead } = await ctx.use(updateBranches(ports, pass, read));
    const rows = read.map((row) => (notRead.includes(row.number) ? unread(row) : row));
    const totals = {
      returned,
      rest: walk.length - read.length,
      linked: links,
      adopted: adoptions,
      updated,
    };
    ports.log.event({ event: 'pr-care-list', detail: countsOf(rows, totals) });
    return { kind: 'done', summary: summaryOf(rows, totals), files: [pullListOf(rows)] };
  });
}

export const prCareJob: JobPlugin = Object.freeze({
  name: 'pr-care',
  fallbackMinutes: 15,
  prepare: prCarePass,
});
