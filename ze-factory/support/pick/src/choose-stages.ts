import { map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { categoryStages, isCategoryStage, readCategories, stateOfStage } from './categories.ts';
import { choose } from './choose.ts';
import { APPROVED_HINT, claimRef, DEFAULT_LIMIT, OWN_HINT, UNMOVED_HINT } from './model.ts';
import type { Board, Comment, Details, Pick, Worker } from './model.ts';
import { markerOf } from './pick-markers.ts';

interface Reader {
  readonly board: Board;
  readonly worker: Worker;
  readonly details: Details;
}

function asWholeReview(comment: Comment, stage: string): readonly Comment[] {
  const { word, fields } = markerOf(comment);
  const named = fields.get('stage');
  const state = stateOfStage(stage);
  if (named === stage) {
    return [{ ...comment, body: comment.body.replace(`stage=${stage}`, `stage=${state}`) }];
  }
  const isWholeClaim = named === state && (word === 'CLAIM' || word === 'RELEASED');
  return isWholeClaim || isCategoryStage(named ?? '') ? [] : [comment];
}

function categoryReader(reader: Reader, item: Pick, stage: string): Reader {
  const { board, worker, details } = reader;
  const state = stateOfStage(stage);
  const hasRef = board.claimRefs.has(claimRef(stage, item.number));
  return {
    board: {
      ...board,
      issues: board.issues.filter((issue) => issue.number === item.number),
      claimRefs: new Set(hasRef ? [claimRef(state, item.number)] : []),
    },
    worker: { ...worker, states: [state] },
    details: {
      comments: (issue, pull, fresh) =>
        map(details.comments(issue, pull, fresh), (comments) =>
          comments.flatMap((comment) => asWholeReview(comment, stage)),
        ),
      checksDone: details.checksDone,
      blockers: details.blockers,
    },
  };
}

function categoryPicks(reader: Reader, item: Pick): Op<readonly Pick[]> {
  return op('category-picks')(async (ctx) => {
    const comments = await ctx.use(reader.details.comments(item.number, item.pull));
    const { open, approved } = readCategories(item.state, comments.map(markerOf));
    if (approved) {
      return [{ ...item, hint: item.state === 'code-review' ? APPROVED_HINT : UNMOVED_HINT }];
    }
    const picks: Pick[] = [];
    for (const stage of categoryStages(item.state)) {
      if (!reader.worker.states.includes(stage)) continue;
      const one = categoryReader(reader, item, stage);
      const [found] = await ctx.use(choose(one.board, one.worker, one.details, 1));
      if (found === undefined) continue;
      if (found.hint === OWN_HINT || open.includes(stage)) picks.push({ ...found, state: stage });
    }
    return picks;
  });
}

function isWholeLine(item: Pick, worker: Worker): boolean {
  return (
    worker.states.includes(item.state) ||
    [OWN_HINT, APPROVED_HINT, UNMOVED_HINT].includes(item.hint)
  );
}

export function chooseStages(
  board: Board,
  worker: Worker,
  details: Details,
  limit: number = DEFAULT_LIMIT,
): Op<readonly Pick[]> {
  return op('choose-stages')(async (ctx) => {
    if (!worker.states.some(isCategoryStage)) {
      return ctx.use(choose(board, worker, details, limit));
    }
    const whole = { ...worker, states: worker.states.map(stateOfStage) };
    const items = await ctx.use(choose(board, whole, details, board.issues.length));
    const picks: Pick[] = [];
    for (const item of items) {
      if (isWholeLine(item, worker)) picks.push(item);
      else picks.push(...(await ctx.use(categoryPicks({ board, worker, details }, item))));
    }
    const own = picks.filter((pick) => pick.hint === OWN_HINT);
    const others = picks.filter((pick) => pick.hint !== OWN_HINT);
    return [...own, ...others].slice(0, limit);
  });
}
