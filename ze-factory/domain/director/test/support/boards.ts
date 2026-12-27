import { err, ok } from '@better-effect/core';
import { PickError } from '@better-effect/tools-pick';
import type { BoardSource } from '@better-effect/zf-ports';

export const NO_BOARD: BoardSource = Object.freeze({
  board: () => async () => Promise.resolve(err(new PickError({ message: 'no board' }))),
});

export function boardOfIssues(
  issues: readonly { readonly number: number; readonly body: string }[],
): BoardSource {
  return {
    board: (now) => async () =>
      Promise.resolve(
        ok({
          board: {
            issues: issues.map(({ number, body }) => ({
              number,
              body,
              title: `issue ${String(number)}`,
              labels: [],
              createdAt: '2026-12-01T00:00:00Z',
              blockedBy: 0,
              blocking: 0,
            })),
            pulls: [],
            claimRefs: new Set<string>(),
            now,
          },
          details: {
            comments: () => async () => Promise.resolve(ok([])),
            checksDone: () => async () => Promise.resolve(ok(true)),
            blockers: () => async () => Promise.resolve(ok([])),
          },
        }),
      ),
  };
}
