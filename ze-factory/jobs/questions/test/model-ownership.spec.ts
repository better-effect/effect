import { describe, expect, it } from '@rstest/core';
import { ago, ask, comment, decide, modelWorld, PAGES, WAIT } from './support/model-world.ts';
const VOTES = Object.freeze(['kind:decision', 'stage:decide']);
describe('an unsigned question asked during this job', () => {
  it('[QMO-01] keeps a stored question out of quorum and enforcement across label and title changes', async () => {
    const w = modelWorld({ issues: [decide(1, { labels: [WAIT] })], comments: {}, pages: PAGES });
    expect((await w.run()).items).toMatchObject([{ kind: 'no-question' }]);
    w.tracker.addComment(1, ask(46, -0.05));
    w.change(1, {});
    expect((await w.run()).items).toEqual([]);
    expect(w.kit.stored.value).toMatchObject({ read: { 'own:1:Q46': ago(-0.05) } });
    w.change(1, { labels: VOTES, title: 'changed after wait' });
    expect((await w.run()).items).toEqual([]);
    expect((await w.run()).items).toEqual([]);
    w.change(1, { labels: ['kind:decision'], title: 'Owner decision Q46 (DL-123): example' });
    expect((await w.run()).items).toEqual([]);
    w.change(1, { labels: VOTES });
    w.tracker.addComment(1, comment(47, 'ANSWER Q46 (owner, x): A.', -1));
    expect((await w.run()).items).toMatchObject([{ kind: 'quorum' }]);
  });
  it('[QMO-02] uses the saved ownership timestamp after another run has replaced the time window', async () => {
    const stored = { version: 1, read: { 'own:1:Q46': ago(9), 'own:1': '1:2' } };
    const w = modelWorld({ stored, issues: [decide()], pages: PAGES });
    expect((await w.run()).items).toEqual([]);
    w.tracker.addComment(1, ask(46, 2, 'a newer question from the owner'));
    w.change(1, {});
    expect((await w.run()).items).toMatchObject([{ kind: 'quorum' }]);
  });
  it('[QMO-03] holds quorum when an unsigned question appears before the next waiting scan', async () => {
    const w = modelWorld({ issues: [decide()], comments: {} });
    expect((await w.run(false)).items).toMatchObject([{ kind: 'quorum' }]);
    w.tracker.addComment(1, ask(46, -0.05));
    w.change(1, { title: 'changed' });
    expect((await w.run()).items).toEqual([]);
  });
});
