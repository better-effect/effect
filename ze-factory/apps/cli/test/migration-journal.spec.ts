import { readFileSync } from 'node:fs';
import { ok, err, run } from '@better-effect/kernel';
import { describe, expect, it, rs } from '@rstest/core';
import { fakeFiles } from '@better-effect/zf-testkit';
import { labelCatalog } from '@better-effect/zf-process-rules';
import { request } from '../src/label-sync.ts';
import { migrationFailure, preview } from '../src/migration-github.ts';
import { resolvedRow, fingerprint, parseResolutions } from '../src/migration-resolutions.ts';
import { replayMigration } from '../src/migration-journal.ts';

rs.mock('../src/label-sync.ts', () => ({ request: rs.fn() }));

const policy = {
  repository: 'better-effect/effect',
  maintainers: ['maintainer'],
  bots: ['bot'],
  replacements: ['scope:tools', 'priority:P2'],
  catalog: labelCatalog(
    readFileSync(new URL('../../../config/labels.md', import.meta.url), 'utf8'),
  ),
};
const original = ['scope:tools', 'priority:P2', 'extra:keep'];
const issue = {
  number: 77,
  author: 'bot',
  title: 'docs(ze-factory): explain the queue',
  body: 'Follow-up from code review of #70.',
  available: true,
};

function fixture(person = false) {
  const local = fakeFiles();
  const labels = new Set(person ? ['scope:tools', 'from:person'] : original);
  const writes: string[] = [];
  const flags = { lost: false, claimed: false, confirmed: true, filing: 'Follow-up filed: #77' };
  const text = () =>
    JSON.stringify({ ...issue, body: person ? 'Person request' : issue.body, labels: [...labels] });
  const journal = {
    dir: '/home',
    files: local.runs,
    policy,
    live: new Set(original),
    out: () => undefined,
  };
  const read = (target: string) => {
    if (target.includes('/comments?'))
      return JSON.stringify({
        body: flags.confirmed
          ? flags.filing
          : 'Follow-up filed: #777 (related to #77)\n```md\nFollow-up filed: #77\n```',
      });
    if (target.includes('/git/matching-refs/'))
      return flags.claimed ? 'refs/heads/claim/plan-77' : 'refs/heads/claim/job-triage';
    return text();
  };
  rs.mocked(request).mockImplementation((args) => async () => {
    const target = args.find((arg) => arg.startsWith('repos/')) ?? '';
    if (!args.includes('-X')) return Promise.resolve(ok(read(target)));
    expect(local.runFiles()['/home/changes.ndjson']).toContain('scope:tools');
    expect(local.runFiles()['/home/progress.json']).toContain('"pending":true');
    const label = args.at(-1) ?? '';
    writes.push(label);
    if (args.includes('POST')) labels.add(label.slice('labels[]='.length));
    else labels.delete(decodeURIComponent(target.split('/').at(-1) ?? ''));
    if (flags.lost) return Promise.resolve(err(migrationFailure('Interrupted')));
    return Promise.resolve(ok(''));
  });
  return { journal, labels, writes, flags, local };
}

describe('one-time issue migration', () => {
  it('does not park a human request or an unconfirmed review follow-up through named resolutions', async () => {
    const person = {
      ...issue,
      labels: [...original, 'from:person'],
      body: 'Requested by a person',
    };
    const line = `- #77 ${fingerprint(person)} from:person type:docs scope:factory priority:P3 | Person request`;
    expect(resolvedRow({ ...policy, resolutions: parseResolutions(line) }, person)).toBeUndefined();
    const { journal, flags, writes, local } = fixture();
    flags.confirmed = false;
    const reviewed = `- #77 ${fingerprint({ ...issue, labels: original })} from:code-review type:docs scope:factory priority:P3 | Review`;
    const resolutions = parseResolutions(reviewed);
    expect((await run(preview({ ...policy, resolutions }, journal.out))).kind).toBe('failure');
    expect(local.runFiles()).toEqual({});
    expect(
      (await run(replayMigration({ ...journal, policy: { ...policy, resolutions } }, false))).kind,
    ).toBe('failure');
    expect(writes).toEqual([]);
  });
  it('targets a reviewed staged ambiguity in an isolated journal and undoes it after a lost response', async () => {
    const { journal, flags, writes, labels, local } = fixture();
    labels.add('stage:plan');
    const before = [...labels];
    const digest = fingerprint({ ...issue, labels: before });
    const line = `- #77 ${digest} from:plan type:docs scope:factory priority:P2 | Discovery recorded in #70`;
    const resolutions = parseResolutions(line);
    expect(resolutions?.size).toBe(1);
    expect(parseResolutions(`${line}\n${line}`)).toBeUndefined();
    expect(parseResolutions(line.replace('type:docs', 'stage:green'))).toBeUndefined();
    const reviewed = { ...journal, policy: { ...policy, resolutions } };
    const apply = async () => run(replayMigration(reviewed, false));
    expect((await apply()).kind).toBe('failure');
    flags.confirmed = false;
    flags.claimed = true;
    expect((await apply()).kind).toBe('failure');
    flags.claimed = false;
    labels.add('changed');
    expect((await apply()).kind).toBe('failure');
    labels.delete('changed');
    expect(writes).toEqual([]);
    flags.lost = true;
    expect((await apply()).kind).toBe('failure');
    flags.lost = false;
    expect((await apply()).kind).toBe('ok');
    expect((await apply()).kind).toBe('ok');
    expect(labels.has('stage:plan')).toBe(true);
    expect(labels.has('from:plan')).toBe(true);
    expect(local.runFiles()['/home/resolved.md']).toBe(line);
    const changed = parseResolutions(line.replace('from:plan ', 'from:red '));
    expect(
      (
        await run(
          replayMigration({ ...journal, policy: { ...policy, resolutions: changed } }, false),
        )
      ).kind,
    ).toBe('failure');
    expect((await run(replayMigration(journal, true))).kind).toBe('ok');
    expect(labels).toEqual(new Set(before));
  });
  it('recognizes two explained filings without counting a cited issue as a filing', async () => {
    const { journal, flags, writes } = fixture();
    const dry = async () => run(preview(policy, journal.out));
    flags.filing = 'Follow-up filed: #76 (node guard) and #77 (test coverage), both for G02.';
    expect(await dry()).toMatchObject({ kind: 'ok', value: [{ number: 77 }] });
    flags.filing = 'Follow-up filed: #76 (tests) and #77 is the parent issue.';
    expect(await dry()).toMatchObject({ kind: 'ok', value: [] });
    flags.filing = 'Follow-up filed: #76 (related to #77) and #78 (tests).';
    expect(await dry()).toMatchObject({ kind: 'ok', value: [] });
    expect(writes).toEqual([]);
  });
  it('only previews confirmed sources without local or remote writes', async () => {
    const { journal, flags, writes, local } = fixture();
    const dry = async () => run(preview(policy, journal.out));
    expect(await dry()).toMatchObject({ kind: 'ok', value: [{ number: 77 }] });
    flags.confirmed = false;
    expect(await dry()).toMatchObject({ kind: 'ok', value: [] });
    expect(writes).toEqual([]);
    expect(local.runFiles()).toEqual({});
  });
  it('resumes and undoes a P2 default on an existing human request', async () => {
    const { journal, labels, flags } = fixture(true);
    flags.lost = true;
    expect((await run(replayMigration(journal, false))).kind).toBe('failure');
    flags.lost = false;
    expect((await run(replayMigration(journal, false))).kind).toBe('ok');
    expect(labels.has('priority:P2')).toBe(true);
    expect((await run(replayMigration(journal, true))).kind).toBe('ok');
    expect(labels).toEqual(new Set(['scope:tools', 'from:person']));
  });
  it('rechecks the trusted source before resuming but permits undo after lost evidence', async () => {
    const { journal, writes, labels, flags } = fixture();
    flags.lost = true;
    await run(replayMigration(journal, false));
    flags.lost = false;
    flags.confirmed = false;
    expect((await run(replayMigration(journal, false))).kind).toBe('failure');
    expect(writes).toHaveLength(1);
    expect((await run(replayMigration(journal, true))).kind).toBe('ok');
    expect(labels).toEqual(new Set(original));
  });
  it('recovers a write after losing the response, respects claims, and reverses only journaled changes after catalog drift', async () => {
    const { journal, labels, writes, flags } = fixture();
    const apply = async () => run(replayMigration(journal, false));
    flags.lost = true;
    expect((await apply()).kind).toBe('failure');
    expect(labels.has('from:code-review')).toBe(true);
    flags.lost = false;
    flags.claimed = true;
    expect((await apply()).kind).toBe('failure');
    expect(writes).toHaveLength(1);
    flags.claimed = false;
    expect((await apply()).kind).toBe('ok');
    expect((await apply()).kind).toBe('ok');
    expect(writes).toHaveLength(6);
    expect(labels).toEqual(
      new Set(['extra:keep', 'type:docs', 'scope:factory', 'from:code-review', 'priority:P3']),
    );
    const undo = async () =>
      run(
        replayMigration({ ...journal, policy: { ...policy, catalog: [], replacements: [] } }, true),
      );
    journal.live.delete('scope:tools');
    const missing = await undo();
    expect(missing.kind).toBe('failure');
    if (missing.kind === 'failure') expect(missing.error.line).toContain('scope:tools');
    journal.live.add('scope:tools');
    expect((await undo()).kind).toBe('ok');
    expect((await undo()).kind).toBe('ok');
    expect(writes).toHaveLength(12);
    expect(labels).toEqual(new Set(original));
  });
  it('never overwrites a concurrent change, even after an interrupted apply', async () => {
    const { journal, labels, writes, flags } = fixture();
    flags.lost = true;
    await run(replayMigration(journal, false));
    flags.lost = false;
    labels.add('wait:owner');
    expect((await run(replayMigration(journal, true))).kind).toBe('failure');
    expect(writes).toHaveLength(1);
    labels.delete('wait:owner');
    expect((await run(replayMigration(journal, true))).kind).toBe('ok');
    expect(labels).toEqual(new Set(original));
  });
});
