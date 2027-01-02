import { gateNamedIn, touchedAt, withoutFooter } from '@better-effect/zf-process-rules';
import type { AskFacts } from '@better-effect/zf-process-rules';
import type { TrackerComment } from '@better-effect/zf-model';
import { oneLineOf } from '@better-effect/zf-job-contract';
import type { WaitFacts } from './waits.ts';
const KEY = Object.freeze(/^Cause: ([a-z0-9]+(?:-[a-z0-9]+){0,5}) \(Q(\d+)\)$/u);
function match(body: string): RegExpExecArray | undefined {
  const found = KEY.exec(withoutFooter(body));
  return found?.[1] !== undefined && found[1].length <= 60 ? found : undefined;
}
export function isCauseLine(body: string): boolean {
  return match(body) !== undefined;
}
export function newestFirst(a: TrackerComment, b: TrackerComment): number {
  const delta = Date.parse(touchedAt(b)) - Date.parse(touchedAt(a));
  return delta === 0 ? b.id - a.id : delta;
}
export function causeOf(
  comments: readonly TrackerComment[],
  question: AskFacts,
): string | undefined {
  const eligible = comments.filter(
    (c) =>
      c.trusted &&
      Date.parse(touchedAt(c)) > Date.parse(question.at) &&
      match(c.body)?.[2] === question.id,
  );
  const newest = eligible.toSorted(newestFirst)[0];
  return newest === undefined ? undefined : match(newest.body)?.[1];
}
export function groupKey(w: WaitFacts, names: readonly string[]): string | undefined {
  const gate = gateNamedIn(w.title, names);
  return gate === undefined ? w.cause : `gate-${gate}`;
}
interface CauseInUse {
  readonly key: string;
  readonly count: number;
  readonly title: string;
}
export function causesInUse(
  waits: readonly WaitFacts[],
  names: readonly string[],
  titles: ReadonlyMap<number, string>,
): readonly CauseInUse[] {
  const result = new Map<string, CauseInUse>();
  for (const wait of waits) {
    const key = groupKey(wait, names);
    if (key === undefined) continue;
    const prior = result.get(key);
    result.set(key, {
      key,
      count: (prior?.count ?? 0) + 1,
      title: prior?.title ?? oneLineOf(titles.get(wait.number) ?? wait.title, 256),
    });
  }
  return [...result.values()];
}
