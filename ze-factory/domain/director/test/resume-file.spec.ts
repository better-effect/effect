import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { fakeFiles, FAKE_PID } from '@better-effect/zf-testkit';
import { parseResume, readResume, writeResume } from '../src/resume-file.ts';
import type { ResumeData } from '../src/resume-file.ts';

const DATA: ResumeData = {
  startId: 'start-1',
  at: 1000,
  pausedUntil: { all: 5000, search: 7000 },
  queue: [
    { slot: 'a', issue: 7, kind: 'request', label: 'spec', since: 10, passed: 2, leftAt: 1000 },
  ],
};

function depsOf(): Parameters<typeof writeResume>[0] {
  return {
    env: {},
    files: fakeFiles({}),
    host: { pid: FAKE_PID, hostName: 'mbp', userHome: '/home/octo' },
  };
}

describe('resume file: unit tests generated from this BDD description: Given the resume data of a stop, When it is written and the next start reads it, Then the start that follows that stop gets the data back, a file of another start is ignored, and a broken file is no data', () => {
  it('[RSM-10] the data of the last start is read back (valid)', async () => {
    const deps = depsOf();
    await run(writeResume(deps, DATA));
    expect(await run(readResume(deps, 'start-1'))).toStrictEqual({ kind: 'ok', value: DATA });
    const drains: ResumeData = { ...DATA, stop: 'drain' };
    await run(writeResume(deps, drains));
    expect(await run(readResume(deps, 'start-1'))).toStrictEqual({ kind: 'ok', value: drains });
  });

  it('[RSM-11] a file of another start, no file and no earlier state give no data (invalid)', async () => {
    const deps = depsOf();
    expect(await run(readResume(deps, 'start-1'))).toStrictEqual({ kind: 'ok', value: undefined });
    await run(writeResume(deps, DATA));
    expect(await run(readResume(deps, 'start-2'))).toStrictEqual({ kind: 'ok', value: undefined });
    expect(await run(readResume(deps, undefined))).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[RSM-12] a cut file or a wrong field never throws: the needed fields decide, the others fall back (exceptional)', () => {
    expect(parseResume('{"startId":"a"')).toBeUndefined();
    expect(parseResume('null')).toBeUndefined();
    expect(parseResume('{"startId":7,"at":1}')).toBeUndefined();
    expect(parseResume('{"startId":"a","at":"now"}')).toBeUndefined();
    expect(
      parseResume(
        '{"startId":"a","at":1,"pausedUntil":{"all":-4,"core":"soon","search":9},"queue":[{"slot":"x"},3],"stop":"now","new":true}',
      ),
    ).toStrictEqual({ startId: 'a', at: 1, pausedUntil: { search: 9 }, queue: [] });
    const [place] = DATA.queue;
    const queue = [place, { slot: 'a', since: 10 }, { ...place, kind: 'check' }];
    const broken = [
      { ...place, passed: -1 },
      { ...place, label: 7 },
      { ...place, leftAt: 'x' },
    ];
    expect(
      parseResume(JSON.stringify({ ...DATA, queue: [...queue, ...broken] }))?.queue,
    ).toStrictEqual([place]);
    expect(parseResume('{"startId":"a","at":1,"pausedUntil":7}')?.pausedUntil).toStrictEqual({});
  });
});
