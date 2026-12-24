import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { chooseWhole } from './choose.ts';
import {
  candidates,
  claimRef,
  comparePicks,
  issueOfPull,
  PICK_LIMIT,
  priorityOf,
  repairRank,
  stateOf,
} from './model.ts';
import type { Board, Candidate, Details, PickTrace, Worker } from './model.ts';

export interface PickReportRow {
  readonly number: number;
  readonly priority: string;
  readonly state: string | undefined;
  readonly linkedPull: number | undefined;
  readonly baseRank: number | undefined;
  readonly checked: boolean;
  readonly eligible: readonly string[] | undefined;
  readonly skip: string | undefined;
  readonly explanation: string | undefined;
  readonly repair: number;
  readonly conflict: boolean;
  readonly held: boolean;
  readonly claimRef: boolean;
}

export function pickReport(
  board: Board,
  verification?: { readonly details: Details; readonly workers: readonly Worker[] },
): Op<readonly PickReportRow[]> {
  return op('pick-report')(async (ctx) => {
    const reasons = new Map<number, string>();
    const conflicts = new Set<number>();
    const matched = new Map<number, readonly string[]>();
    let ranked: readonly Candidate[] = [];
    const trace: PickTrace = {
      skip: (id, why) => {
        reasons.set(id, why);
      },
      conflict: (id) => {
        conflicts.add(id);
      },
      ranked: (items) => {
        ranked = items;
      },
    };
    const shortlist = verification
      ? await ctx.use(
          chooseWhole(board, undefined, verification.details, PICK_LIMIT, trace, {
            workers: verification.workers,
            matched: (id, ids) => {
              matched.set(id, ids);
            },
          }),
        )
      : [];
    if (!verification) {
      ranked = candidates(board, undefined, trace);
      const collectConflicts = () => {
        for (const c of ranked) {
          if (c.pull?.signals?.conflict === true && !c.pull.draft) conflicts.add(c.issue.number);
        }
      };
      collectConflicts();
    }
    const selected = new Set(shortlist.map((p) => p.number));
    const byNumber = new Map(ranked.map((c) => [c.issue.number, c]));
    const order = [
      ...shortlist.map((p) => p.number),
      ...ranked.filter((c) => !selected.has(c.issue.number)).map((c) => c.issue.number),
    ];
    const ranks = new Map(order.map((id, i) => [id, i]));
    const linked = new Map<number, number>();
    for (const pull of board.pulls) {
      const n = issueOfPull(pull);
      if (n !== undefined && !linked.has(n)) linked.set(n, pull.number);
    }
    const explain = (): Map<number, string> => {
      const explanations = new Map<number, string>();
      let previous: Candidate | undefined;
      for (const id of order) {
        const c = byNumber.get(id);
        if (!c || reasons.has(id)) continue;
        const reason = previous
          ? `After #${String(previous.issue.number)} · ${comparePicks(previous, c, conflicts)[1]}`
          : 'First in picker order';
        explanations.set(id, reason);
        previous = c;
      }

      return explanations;
    };
    const explanations = explain();
    return board.issues.map((issue) => {
      const id = issue.number;
      const c = byNumber.get(id);
      const state = stateOf(issue);
      return {
        number: id,
        state,
        priority: priorityOf(issue),
        linkedPull: linked.get(id),
        baseRank: ranks.get(id),
        checked: selected.has(id),
        eligible: selected.has(id) ? matched.get(id) : undefined,
        skip: reasons.get(id),
        explanation: explanations.get(id),
        repair: c ? repairRank(c) : 2,
        conflict: conflicts.has(id),
        held: c?.held ?? false,
        claimRef: state !== undefined && board.claimRefs.has(claimRef(state, id)),
      };
    });
  });
}
