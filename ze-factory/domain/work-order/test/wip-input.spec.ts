import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit, fakeLog, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { wipInputText, wipText } from '../src/wip-input.ts';

const TIP = '3'.repeat(40);

function bedOf(tip: string | undefined) {
  const git = fakeGit({
    remote: { main: SAMPLE_SHA, ...(tip === undefined ? {} : { 'wip/12': tip }) },
    logs: { '/main': ['abc1234 feat: one'] },
    changed: ['.wip/run-1/plan-draft.md'],
  });
  const log = fakeLog();
  return { git, log, context: { git, log, mainClone: '/main' } };
}

describe('input of the wip branch: unit tests generated from this BDD description: Given an item with or without a branch wip/<issue>, When the order is prepared, Then the branch is fetched and the text names it, its sha, its commits and the files of the runs (WIPI-01), an item with no branch has no text and no fetch (WIPI-02), a remote that fails gives no text and one event (WIPI-03), and a long list is cut with a count (WIPI-04)', () => {
  it('[WIPI-01] the branch is fetched, and the text names the head, the commits and the files (valid)', async () => {
    const { git, context } = bedOf(TIP);
    const read = await run(wipInputText(context, 12));
    const text = read.kind === 'ok' ? (read.value ?? '') : '';
    expect(text).toContain(`\`origin/wip/12\` is at \`${TIP}\``);
    expect(text).toContain('- abc1234 feat: one');
    expect(text).toContain('- .wip/run-1/plan-draft.md');
    expect(git.calls.filter((call) => call.method === 'fetch')).toMatchObject([
      { args: ['wip/12'] },
    ]);
  });

  it('[WIPI-02] an item with no branch gives no text and starts no fetch (invalid)', async () => {
    const { git, context } = bedOf(undefined);
    expect(await run(wipInputText(context, 12))).toMatchObject({ kind: 'ok', value: undefined });
    expect(git.calls.map((call) => call.method)).toStrictEqual(['remoteHead']);
  });

  it('[WIPI-03] a remote that fails gives no text and logs the reason (exceptional)', async () => {
    const { git, log, context } = bedOf(TIP);
    git.failNext('fetch', '', 'no network');
    expect(await run(wipInputText(context, 12))).toMatchObject({ kind: 'ok', value: undefined });
    expect(log.events).toStrictEqual([
      { event: 'wip-fetch-failed', detail: { issue: 12, why: 'no network' } },
    ]);
    git.failNext('fetch', '', 'no network');
    const quiet = { git, mainClone: '/main' };
    expect(await run(wipInputText(quiet, 12))).toMatchObject({ kind: 'ok', value: undefined });
  });

  it('[WIPI-04] a long list is cut with the count of the rest, and an empty list says none (valid)', () => {
    const commits = Array.from({ length: 53 }, (_, at) => `c${String(at)}`);
    const text = wipText({ branch: 'wip/12', sha: TIP, commits, files: [] });
    expect(text).toContain('- c49\n- and 3 more\n');
    expect(text).not.toContain('- c50');
    expect(text).toContain('- none');
  });
});
