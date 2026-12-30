import type { TrackerComment } from '@better-effect/zf-model';

let count = 0;

export function comment(body: string, over: Partial<TrackerComment> = {}): TrackerComment {
  count += 1;
  const at = '2026-12-20T00:00:00Z';
  return {
    id: count,
    url: `https://github.com/o/r/issues/1#issuecomment-${String(count)}`,
    author: 'octo',
    createdAt: at,
    updatedAt: at,
    body,
    trusted: true,
    ...over,
  };
}

export const HEAD =
  'TRACE worker=a/b/c model=m run=a/b/c@20261227T132505Z outcome=handed-off off-path=1 tokens=1 cost=0.1';

export function traceBody(lines: readonly string[], after: readonly string[] = []): string {
  return [HEAD, 'read: routes/x.md', ...lines, 'self-check: clean', ...after].join('\n');
}
