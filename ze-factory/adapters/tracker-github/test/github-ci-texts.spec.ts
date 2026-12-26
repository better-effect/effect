import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { trackerPort } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';
import { githubCiTexts } from '../src/github-ci-texts.ts';

const REPOSITORY = 'octo/repo';

function portOf(answer: ReturnType<typeof ok<string>> | ReturnType<typeof err<TrackerError>>) {
  const seen: string[] = [];
  const gh: GhRun = (args) => {
    seen.push(args.join(' '));
    return async () => Promise.resolve(answer);
  };
  return {
    port: githubCiTexts({ run: gh, repository: REPOSITORY, trust: { trustedLogins: [] } }),
    seen,
  };
}

describe('the whole log of a job: unit tests generated from this BDD description: Given a finished job on GitHub, When its log is read, Then each line loses the job name, the step, the time and the colors, and keeps its tabs (GCT-01), an empty log is an empty text (GCT-02), a read that fails is a failure (GCT-03), and the tracker port has the reader (GCT-04)', () => {
  it('[GCT-01] each line holds only its text (valid)', async () => {
    const red = `${String.fromCodePoint(27)}[31m| bad${String.fromCodePoint(27)}[0m`;
    const at = 'Runner tests\tRunner tests\t2026-12-24T22:00:00.1234567Z ';
    const { port, seen } = portOf(ok(`${at}runner-test-begin: 1 . x\n${at}${red}\n${at}| a\tb\n`));
    expect(await run(port.jobText(7))).toMatchObject({
      value: 'runner-test-begin: 1 . x\n| bad\n| a\tb\n',
    });
    expect(seen).toStrictEqual(['run view --job 7 -R octo/repo --log']);
  });

  it('[GCT-02] an empty log is an empty text (invalid)', async () => {
    expect(await run(portOf(ok('')).port.jobText(7))).toMatchObject({ value: '' });
  });

  it('[GCT-03] a read that fails is a failure (exceptional)', async () => {
    const lost = new TrackerError({
      message: 'no log',
      class: 'outage',
      status: undefined,
      write: false,
    });
    expect((await run(portOf(err(lost)).port.jobText(7))).kind).toBe('failure');
  });

  it('[GCT-04] the tracker port has the reader (valid)', () => {
    const port = trackerPort({
      repository: REPOSITORY,
      trustedLogins: [],
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: '/bodies',
      now: () => 0,
      exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
    });
    expect(port.ciTexts).toBeDefined();
  });
});
