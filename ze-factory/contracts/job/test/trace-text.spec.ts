import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { traceText } from '../src/index.ts';

const SHA = 'e'.repeat(40);
const FOLDER = '.wip/octo-pc-mac-worker-3-20261227T092928Z';
const HEAD = 'TRACE worker=a/b/c model=m outcome=handed-off';
const WIP = `wip: branch=wip/7 sha=${SHA} folder=${FOLDER}`;
const FULL = `${HEAD}\nguess in tasks/x.md: one\nself-check: clean\n`;

const gitWith = (): FakeGit => fakeGit({ files: { [`${SHA}:${FOLDER}/trace.md`]: FULL } });

const shown = (git: FakeGit): readonly unknown[] =>
  git.calls.filter(({ method }) => method === 'showFile').map(({ args }) => args);

async function textOf(body: string, git = gitWith()): Promise<string | undefined> {
  const done = await run(traceText({ git }, { body }));
  return done.kind === 'ok' ? done.value : 'no value';
}

describe('the text of a trace note: unit tests generated from the cases of #5290', () => {
  it('[TRT-01] a note with a wip line gives the trace.md of its commit, also with CRLF and with more lines (valid)', async () => {
    for (const body of [
      `${HEAD}\n${WIP}`,
      `${HEAD}\r\n${WIP}\r\nwip push failed: x`,
      `${HEAD}\n${WIP}\nwip file not kept: logs/gate-0.log (the mask failed)`,
    ]) {
      const git = gitWith();
      expect(await textOf(body, git)).toBe(FULL);
      expect(shown(git)).toStrictEqual([[SHA, `${FOLDER}/trace.md`]]);
    }
  });

  it('[TRT-02] a note with no wip line, and one whose trace.md was not kept, give their own text, and git is not asked (valid)', async () => {
    for (const body of [
      FULL,
      `${FULL}wip push failed: no network`,
      `${FULL}${WIP}\nwip file not kept: trace.md (the mask failed)`,
    ]) {
      const git = gitWith();
      expect(await textOf(body, git)).toBe(body);
      expect(shown(git)).toStrictEqual([]);
    }
  });

  it('[TRT-03] a commit that is gone, a read that fails and a wip line of another form give no text, never the short note (exceptional, invalid)', async () => {
    const short = `${HEAD}\n${WIP}`;
    expect(await textOf(short, fakeGit())).toBeUndefined();
    const cut = gitWith();
    cut.failNext('showFile', 'bad object');
    expect(await textOf(short, cut)).toBeUndefined();
    for (const line of [
      WIP.replace(SHA, 'e'.repeat(39)),
      WIP.replace('.wip/', '../'),
      `${WIP} more=1`,
      'wip: ',
    ]) {
      const git = gitWith();
      expect(await textOf(`${HEAD}\n${line}`, git)).toBeUndefined();
      expect(shown(git)).toStrictEqual([]);
    }
  });

  it('[TRT-04] [regression] a nested wip folder is rejected before asking git (invalid)', async () => {
    const git = gitWith();
    const body = `${HEAD}\n${WIP.replace(FOLDER, '.wip/a/b')}`;
    expect(await textOf(body, git)).toBeUndefined();
    expect(git.calls).toStrictEqual([]);
  });
});
