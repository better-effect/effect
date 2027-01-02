import type { MergeGroupRun } from '@better-effect/zf-ports';
import type { NotedKey } from './failed-run.ts';
import type { RunNote } from './run-notes.ts';

export const CAUSE_PULLS = 3;
export const CAUSE_WINDOW_MS = 86_400_000;
export const CAUSE_FRESH_MS = 7_200_000;
export const RUNS_READ_MS = 2 * CAUSE_WINDOW_MS;
export const KEYS_PER_CAUSE = 100;

export interface Counted {
  readonly run: MergeGroupRun;
  readonly keys: readonly NotedKey[];
}

export interface RunsInput {
  readonly runs: readonly MergeGroupRun[];
  readonly notes: ReadonlyMap<number, RunNote>;
  readonly now: number;
}

export interface CauseInput {
  readonly counted: readonly Counted[];
  readonly known: ReadonlyMap<string, number>;
  readonly repaired: ReadonlyMap<string, number>;
  readonly now: number;
}

export interface SharedCause {
  readonly issue: number | undefined;
  readonly main: NotedKey;
  readonly keys: readonly NotedKey[];
  readonly runs: readonly number[];
  readonly pulls: readonly number[];
}

function isRecentFailure(run: MergeGroupRun, now: number): boolean {
  return run.state === 'failed' && Date.parse(run.startedAt) >= now - CAUSE_WINDOW_MS;
}

const chainKeyOf = ({ key, kind, task }: NotedKey): string =>
  kind === 'gate' ? `gate ${task}` : key;

function inheritedBy(
  run: MergeGroupRun,
  byHead: ReadonlyMap<string, MergeGroupRun>,
  notes: ReadonlyMap<number, RunNote>,
): ReadonlySet<string> | undefined {
  const inherited = new Set<string>();
  const seen = new Set([run.id]);
  let parent = byHead.get(run.baseSha);
  while (parent !== undefined && !seen.has(parent.id) && parent.state !== 'passed') {
    seen.add(parent.id);
    if (parent.state === 'running') return undefined;
    if (parent.state === 'failed') {
      const note = notes.get(parent.id);
      if (note === undefined) return undefined;
      for (const key of note.keys) inherited.add(chainKeyOf(key));
    }
    parent = byHead.get(parent.baseSha);
  }
  return inherited;
}

export function countedRunsOf({ runs, notes, now }: RunsInput): readonly Counted[] {
  const byHead = new Map(runs.map((run) => [run.headSha, run]));
  return runs.flatMap((run): readonly Counted[] => {
    const note = notes.get(run.id);
    if (!isRecentFailure(run, now) || note?.outside !== true) return [];
    const inherited = inheritedBy(run, byHead, notes);
    if (inherited === undefined) return [];
    const keys = note.keys.filter((key) => key.kind !== 'step' && !inherited.has(chainKeyOf(key)));
    return keys.length === 0 ? [] : [{ run, keys }];
  });
}

function afterRepair(
  { run, keys }: Counted,
  repaired: ReadonlyMap<string, number>,
): readonly Counted[] {
  const started = Date.parse(run.startedAt);
  const live = keys.filter(({ key }) => started > (repaired.get(key) ?? 0));
  return live.length === 0 ? [] : [{ run, keys: live }];
}

const byText = (a: NotedKey, b: NotedKey): number => (a.key < b.key ? -1 : 1);

function causeOf(held: readonly Counted[], main: NotedKey, issue: number | undefined): SharedCause {
  const others = new Map(held.flatMap(({ keys }) => keys).map((key) => [key.key, key]));
  others.delete(main.key);
  return {
    issue,
    main,
    keys: [main, ...[...others.values()].toSorted(byText)].slice(0, KEYS_PER_CAUSE),
    runs: held.map(({ run }) => run.id),
    pulls: [...new Set(held.map(({ run }) => run.pull))].toSorted((a, b) => a - b),
  };
}

interface Split {
  readonly causes: readonly SharedCause[];
  readonly rest: readonly Counted[];
}

function knownCauses(live: readonly Counted[], known: ReadonlyMap<string, number>): Split {
  const held = new Map<number, Counted[]>();
  const rest: Counted[] = [];
  for (const each of live) {
    const issue = [...known].find(([key]) => each.keys.some((own) => own.key === key))?.[1];
    if (issue === undefined) rest.push(each);
    else held.set(issue, [...(held.get(issue) ?? []), each]);
  }
  const causes = [...held].flatMap(([issue, runs]) => {
    const own = runs.flatMap(({ keys }) => keys).filter(({ key }) => known.get(key) === issue);
    const main = own.toSorted(byText)[0];
    return main === undefined ? [] : [causeOf(runs, main, issue)];
  });
  return { causes, rest };
}

const isFresh = (run: MergeGroupRun, now: number): boolean =>
  Date.parse(run.endedAt ?? run.startedAt) >= now - CAUSE_FRESH_MS;

function topKeyOf(rest: readonly Counted[], now: number): NotedKey | undefined {
  const fresh = new Set(
    rest.filter(({ run }) => isFresh(run, now)).flatMap(({ keys }) => keys.map(({ key }) => key)),
  );
  const pulls = new Map<string, { readonly key: NotedKey; readonly seen: Set<number> }>();
  for (const { run, keys } of rest) {
    for (const key of keys) {
      const entry = pulls.get(key.key) ?? { key, seen: new Set<number>() };
      entry.seen.add(run.pull);
      pulls.set(key.key, entry);
    }
  }
  return [...pulls.values()]
    .filter(({ key, seen }) => seen.size >= CAUSE_PULLS && fresh.has(key.key))
    .toSorted((a, b) =>
      a.seen.size === b.seen.size ? byText(a.key, b.key) : b.seen.size - a.seen.size,
    )[0]?.key;
}

export function sharedCausesOf({
  counted,
  known,
  repaired,
  now,
}: CauseInput): readonly SharedCause[] {
  const live = counted.flatMap((each) => afterRepair(each, repaired));
  const { causes, rest } = knownCauses(live, known);
  const found = [...causes];
  let left = rest;
  for (let top = topKeyOf(left, now); top !== undefined; top = topKeyOf(left, now)) {
    const { key } = top;
    const holds = ({ keys }: Counted): boolean => keys.some((each) => each.key === key);
    found.push(causeOf(left.filter(holds), top, undefined));
    left = left.filter((each) => !holds(each));
  }
  return found.filter(({ pulls }) => pulls.length >= CAUSE_PULLS);
}

export function judgedKeysOf(
  { runs, notes }: Pick<RunsInput, 'runs' | 'notes'>,
  run: MergeGroupRun,
): readonly NotedKey[] | undefined {
  const note = notes.get(run.id);
  if (
    !note?.outside ||
    inheritedBy(run, new Map(runs.map((r) => [r.headSha, r])), notes) === undefined
  )
    return undefined;
  return note.keys;
}
