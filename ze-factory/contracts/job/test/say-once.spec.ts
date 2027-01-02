import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { SAMPLE_ISO, sampleIssue } from '@better-effect/zf-testkit';
import { sayOnce } from '../src/index.ts';
import { jobPortsKit } from '../src/testkit/index.ts';

const SAY = { item: 7, firstLine: 'The branch is behind.', lines: ['', 'Update it.'] };

function commentOf(body: string, trusted: boolean, author = 'other') {
  const url = 'https://github.com/octo/repo/issues/7#issuecomment-1';
  return { id: 1, url, author, createdAt: SAMPLE_ISO, updatedAt: SAMPLE_ISO, body, trusted };
}

function kitWith(body?: string, trusted = true) {
  const comments = body === undefined ? {} : { comments: { 7: [commentOf(body, trusted)] } };
  return jobPortsKit({ issues: [sampleIssue({ number: 7 })], ...comments });
}

function posts(kit: ReturnType<typeof kitWith>): readonly unknown[] {
  return kit.tracker.calls.filter(({ method }) => method === 'postComment').map(({ args }) => args);
}

describe('a job says a thing once', () => {
  it('[JCT-04] the first call posts the lines, the second one posts nothing, and a comment of another trusted author with the same first line counts (valid)', async () => {
    const kit = kitWith();
    expect(await run(sayOnce(kit.ports, SAY))).toStrictEqual({ kind: 'ok', value: 'said' });
    expect(await run(sayOnce(kit.ports, SAY))).toStrictEqual({ kind: 'ok', value: 'stands' });
    expect(posts(kit)).toStrictEqual([[7, 'The branch is behind.\n\nUpdate it.']]);
    const other = kitWith('The branch is behind.\r\nother text');
    expect(await run(sayOnce(other.ports, SAY))).toStrictEqual({ kind: 'ok', value: 'stands' });
    expect(posts(other)).toStrictEqual([]);
  });

  it('[JCT-05] a comment of an author that is not trusted, another first line and the line further down do not count (invalid)', async () => {
    const cases = [
      kitWith('The branch is behind.', false),
      kitWith('The branch is behind. Again.'),
      kitWith('> quote\nThe branch is behind.'),
    ];
    for (const kit of cases) {
      expect(await run(sayOnce(kit.ports, SAY))).toStrictEqual({ kind: 'ok', value: 'said' });
    }
  });

  it('[JCT-06] a failed read posts nothing and is a failure (exceptional)', async () => {
    const kit = kitWith();
    kit.tracker.failNext('comments', 'outage');
    const ended = await run(sayOnce(kit.ports, SAY));
    expect(ended.kind === 'failure' ? ended.error.class : ended.kind).toBe('outage');
    expect(posts(kit)).toStrictEqual([]);
  });

  it('[JCT-10] a first line with a line break and an empty one are a mistake of the job: nothing is read and nothing is posted (invalid)', async () => {
    for (const firstLine of ['One.\nTwo.', 'One.\r\n', '', '  ']) {
      const kit = kitWith();
      const ended = await run(sayOnce(kit.ports, { ...SAY, firstLine }));
      expect(ended.kind === 'defect' ? String(ended.defect) : ended.kind).toContain('firstLine');
      expect(kit.tracker.calls).toStrictEqual([]);
    }
  });
});
