import { describe, expect, it } from '@rstest/core';
import { op, run, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claims, CLAIM_CONCURRENCY } from '../src/airlocks/tracker.ts';
import type { GhRead } from '../src/airlocks/tracker.ts';
import { CLAIM_REF } from '../src/claims-parse.ts';

const REPOSITORY = 'owner/name';
const COUNT = 12;
const REFS = Array.from(
  { length: COUNT },
  (_, index) => `refs/heads/claim/green-${String(index + 1)}`,
);

interface Reader {
  readonly read: GhRead;
  readonly paths: string[];
  readonly peak: () => number;
}

function reader(): Reader {
  const paths: string[] = [];
  let flying = 0;
  let peak = 0;
  const read: GhRead = (args): Op<string> =>
    op('read')(async () => {
      const path = args[2] ?? '';
      paths.push(path);
      flying += 1;
      peak = Math.max(peak, flying);
      for (let wait = 0; wait < 5; wait += 1) await yieldNow();
      flying -= 1;
      if (path.includes('matching-refs')) return REFS.join('\n');
      const issue = /issues\/(?<issue>\d+)\//u.exec(path)?.groups?.['issue'] ?? '0';
      return JSON.stringify(
        `CLAIM stage=green worker=worker-${issue} lease-until=2026-12-16T10:00:00Z`,
      );
    });
  return { read, paths, peak: () => peak };
}

describe('[worker-report-claims] the claim comments are read several at a time', () => {
  it('[WRC-20] the claim ref of a job is no claim of an issue, also when its name ends in a number (invalid)', () => {
    const issueOf = (ref: string) => CLAIM_REF.exec(`refs/heads/claim/${ref}`)?.groups?.['issue'];
    expect(['job-x-12', 'job-worker-1', 'job-triage'].map(issueOf)).toStrictEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(['plan-review-12', 'sync-12'].map(issueOf)).toStrictEqual(['12', '12']);
  });

  it('[WRC-01] reads the comments of the claim refs in parallel and keeps the order of the refs', async () => {
    const source = reader();
    const result = await run(claims(REPOSITORY, source.read));
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.map((claim) => claim.issue)).toStrictEqual(
      Array.from({ length: COUNT }, (_, index) => index + 1),
    );
    expect(result.value[2]).toMatchObject({ stage: 'green', worker: 'worker-3' });
    expect(source.paths[0]).toContain('matching-refs');
    expect(source.paths).toHaveLength(COUNT + 1);
    expect(source.peak()).toBeGreaterThan(1);
    expect(source.peak()).toBeLessThanOrEqual(CLAIM_CONCURRENCY);
  });
});
