import { op, scope } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunGateName } from './gate-parse.ts';

export const APART_GATES: readonly string[] = Object.freeze(['clean-room', 'red-scope']);

export interface LanePlan {
  readonly before: readonly RunGateName[];
  readonly lanes: readonly (readonly RunGateName[])[];
}

export function lanePlanOf(
  names: readonly RunGateName[],
  wanted: readonly (readonly string[])[] = [],
): LanePlan {
  const free = new Set<RunGateName>(names);
  const lanes = wanted.map((lane) =>
    lane.flatMap((wish) => {
      const name = names.find((each) => each === wish);
      return name !== undefined && free.delete(name) ? [name] : [];
    }),
  );
  return {
    before: names.filter((name) => free.has(name)),
    lanes: lanes.filter((lane) => lane.length > 0),
  };
}

export function everyOne<A>(works: readonly Op<A>[]): Op<readonly A[]> {
  return scope<readonly A[]>(async (children) => {
    const values = new Map<number, A>();
    const kept = works.map((work, at) =>
      op('every-one')(async (ctx) => {
        values.set(at, await ctx.use(work));
      }),
    );
    await Promise.all(kept.map(async (work) => children.spawn(work).done));
    return [...values].toSorted(([one], [two]) => one - two).map(([, value]) => value);
  });
}

export function firstFound<A>(works: readonly Op<A | undefined>[]): Op<A | undefined> {
  return scope<A | undefined>(
    async (children) => {
      const found = Promise.withResolvers<A | undefined>();
      const watched = works.map((work) =>
        op('first-found')(async (ctx) => {
          const value = await ctx.use(work);
          if (value !== undefined) found.resolve(value);
        }),
      );
      const allOver = async (): Promise<undefined> => {
        await Promise.all(watched.map(async (work) => children.spawn(work).done));
        return undefined;
      };
      return Promise.race([found.promise, allOver()]);
    },
    { onExit: 'abort' },
  );
}
