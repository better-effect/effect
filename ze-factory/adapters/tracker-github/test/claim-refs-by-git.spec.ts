import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { err, ok, panic, run } from '@better-effect/kernel';
import type { Clock, Op, SyncResult } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import { CLAIM_REF_UNCLEAR } from '@better-effect/zf-ports';
import type { Exec, ExecOutput, GitPort } from '@better-effect/zf-ports';
import { GIT_REST_MS, claimRefWriter } from '../src/claim-refs-by-git.ts';
import type { ClaimRefNote } from '../src/claim-refs-by-git.ts';
import { trackerPort } from '../src/index.ts';

const START = 1_800_000_000_000;
const REF = 'refs/heads/claim/red-7';
const SHA = 'a'.repeat(40);
const EXISTS: ExecOutput = {
  code: 1,
  stdout: '',
  stderr: 'gh: Reference already exists (HTTP 422)',
};

type Made = SyncResult<'created' | 'exists', GitError>;
type Dropped = SyncResult<'deleted' | 'gone' | 'moved', GitError>;

function failed(message: string, stderr = ''): SyncResult<never, GitError> {
  return err(new GitError({ message, args: ['push'], stderr }));
}

interface Rig {
  readonly port: ReturnType<typeof trackerPort>;
  readonly spawned: (readonly string[])[];
  readonly answers: ExecOutput[];
  readonly made: Made[];
  readonly dropped: Dropped[];
  readonly asked: unknown[];
  readonly notes: ClaimRefNote[];
  readonly time: { now: number };
  readonly done: <A>(made: Op<A, TrackerError>) => Promise<string>;
}

function rigOf(folder: string, git = true, createsByAPI = false): Rig {
  const spawned: (readonly string[])[] = [];
  const answers: ExecOutput[] = [];
  const made: Made[] = [];
  const dropped: Dropped[] = [];
  const asked: unknown[] = [];
  const notes: ClaimRefNote[] = [];
  const time = { now: START };
  const exec: Exec = (input) => {
    spawned.push(input.args);
    const next = answers.shift() ?? { code: 0, stdout: '{}', stderr: '' };
    return async () => Promise.resolve(ok(next));
  };
  const writes: Pick<GitPort, 'createRemoteRef' | 'deleteRemoteRef'> = {
    createRemoteRef: (make) => async () => {
      asked.push(make);
      return Promise.resolve(made.shift() ?? ok('created'));
    },
    deleteRemoteRef: (drop) => async () => {
      asked.push(drop);
      return Promise.resolve(dropped.shift() ?? ok('deleted'));
    },
  };
  const port = trackerPort({
    repository: 'octo/repo',
    trustedLogins: [],
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    claimRefs: { ...(git ? { git: writes } : {}), createsByAPI, note: (note) => notes.push(note) },
    bodyFolder: folder,
    exec,
    budget: { cacheEntries: 10, reservePercent: 15, writeGapMs: 0, createsPerHour: 2 },
    now: () => time.now,
  });
  const clock: Clock = {
    now: () => time.now,
    sleep: async (ms) => {
      time.now += ms;
      return Promise.resolve();
    },
  };
  const done = async <A>(work: Op<A, TrackerError>): Promise<string> => {
    const result = await run(work, {}, { clock });
    if (result.kind === 'ok') return `ok:${String(result.value)}`;
    if (result.kind !== 'failure') return result.kind;
    const { class: kind, refused } = result.error;
    return `failure:${kind}${refused === undefined ? '' : `:${refused}`}`;
  };
  return { port, spawned, answers, made, dropped, asked, notes, time, done };
}

describe('claim refs by git: unit tests generated from this BDD description: Given a tracker port with the git writes of a claim ref, When a claim ref is created or deleted, Then git serves it with no gh call and one note says by git (CRG-01), the delete names the commit of the own create, and a ref that another holder made again reads as gone (CRG-02, CRG-03), a git failure that landed nothing goes to the API and git rests for a minute (CRG-04, CRG-05), an unclear push is an ambiguous write and never goes to the API (CRG-06), a create before a marker still waits for the pause and the hour of creates (CRG-07, CRG-08), a ref outside the claim and gate names goes to the API (CRG-09), a port with no git writes uses the API as before (CRG-10), all views of the port share one memory (CRG-11), and with creates by the API only the create of a claim ref leaves git, and one ref is read by its exact name (CRG-12, CRG-13, CRG-14)', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'zf-claim-git-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[CRG-01] a create, a lost create and a delete go through git with no gh call, and each writes one note by git (valid)', async () => {
    const rig = rigOf(folder);
    rig.made.push(ok('created'), ok('exists'));
    expect(await rig.done(rig.port.createRef('claim/red-7', SHA))).toBe('ok:created');
    expect(await rig.done(rig.port.createRef(REF, SHA))).toBe('ok:exists');
    expect(await rig.done(rig.port.deleteRef('claim/red-7'))).toBe('ok:deleted');
    expect(rig.spawned).toStrictEqual([]);
    expect(rig.notes).toStrictEqual([
      { op: 'create', by: 'git', ref: REF, answer: 'created', ms: 0 },
      { op: 'create', by: 'git', ref: REF, answer: 'exists', ms: 0 },
      { op: 'delete', by: 'git', ref: REF, answer: 'deleted', ms: 0 },
    ]);
  });

  it('[CRG-02] the delete names the commit of the own create, and names none after a lost create and after the delete (valid)', async () => {
    const rig = rigOf(folder);
    await rig.done(rig.port.createRef(REF, SHA));
    await rig.done(rig.port.deleteRef(REF));
    await rig.done(rig.port.deleteRef(REF));
    await rig.done(rig.port.createRef(REF, SHA));
    rig.made.push(ok('exists'));
    await rig.done(rig.port.createRef(REF, SHA));
    await rig.done(rig.port.deleteRef(REF));
    const drops = rig.asked.filter((_, index) => [1, 2, 5].includes(index));
    expect(drops).toStrictEqual([
      { ref: REF, sha: SHA },
      { ref: REF, sha: undefined },
      { ref: REF, sha: undefined },
    ]);
  });

  it('[CRG-03] a ref that another holder made again reads as gone, the note says moved, and the next delete reads the ref first (invalid)', async () => {
    const rig = rigOf(folder);
    await rig.done(rig.port.createRef(REF, SHA));
    rig.dropped.push(ok('moved'));
    expect(await rig.done(rig.port.deleteRef(REF))).toBe('ok:gone');
    expect(rig.notes.at(-1)).toMatchObject({ op: 'delete', by: 'git', answer: 'moved' });
    await rig.done(rig.port.deleteRef(REF));
    expect(rig.asked.at(-1)).toStrictEqual({ ref: REF, sha: undefined });
    expect(rig.spawned).toStrictEqual([]);
  });

  it('[CRG-04] a git failure that landed nothing goes to the API with the same meaning, and the note by api names the cause (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.made.push(failed('claim-ref-unsent', 'x\nfatal: Could not read from remote repository.'));
    rig.answers.push(EXISTS);
    expect(await rig.done(rig.port.createRef(REF, SHA))).toBe('ok:exists');
    expect(rig.spawned).toHaveLength(1);
    expect(rig.spawned[0]).toContain('repos/octo/repo/git/refs');
    expect(rig.notes).toStrictEqual([
      {
        op: 'create',
        by: 'api',
        ref: REF,
        answer: 'exists',
        ms: 0,
        why: 'claim-ref-unsent: fatal: Could not read from remote repository.',
      },
    ]);
  });

  it('[CRG-05] after a git failure the API serves for a minute and then git is tried again, and a ref of the API is deleted by git at its commit (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.made.push(failed('claim-ref-refused'));
    expect(await rig.done(rig.port.createRef(REF, SHA))).toBe('ok:created');
    rig.time.now += GIT_REST_MS - 1;
    expect(await rig.done(rig.port.createRef('claim/red-8', SHA))).toBe('ok:created');
    expect(rig.asked).toHaveLength(1);
    expect(rig.notes.at(-1)).toMatchObject({ by: 'api', why: 'git rests after a failure' });
    rig.time.now += 1;
    expect(await rig.done(rig.port.deleteRef(REF))).toBe('ok:deleted');
    expect(rig.asked.at(-1)).toStrictEqual({ ref: REF, sha: SHA });
    expect(rig.spawned).toHaveLength(2);
  });

  it('[CRG-06] an unclear push is an ambiguous write, asks no API and does not rest git (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.made.push(failed(CLAIM_REF_UNCLEAR));
    rig.dropped.push(failed(CLAIM_REF_UNCLEAR));
    expect(await rig.done(rig.port.createRef(REF, SHA))).toBe('failure:ambiguous-write');
    expect(await rig.done(rig.port.deleteRef(REF))).toBe('failure:ambiguous-write');
    expect(rig.spawned).toStrictEqual([]);
    expect(rig.notes.map((note) => [note.by, note.answer])).toStrictEqual([
      ['git', 'unclear'],
      ['git', 'unclear'],
    ]);
    expect(await rig.done(rig.port.createRef(REF, SHA))).toBe('ok:created');
    expect(rig.asked).toHaveLength(3);
  });

  it('[CRG-07] a create before a marker starts no push while the calls are paused, and a delete with no marker after it still goes (invalid)', async () => {
    const rig = rigOf(folder);
    rig.port.pauseUntil?.({ core: START + 5000 });
    expect(await rig.done(rig.port.createRef(REF, SHA, 1))).toBe('failure:rate-limited:paused');
    expect(rig.asked).toStrictEqual([]);
    expect(rig.notes).toStrictEqual([]);
    expect(await rig.done(rig.port.deleteRef(REF))).toBe('ok:deleted');
    rig.time.now += 5001;
    expect(await rig.done(rig.port.createRef(REF, SHA, 1))).toBe('ok:created');
  });

  it('[CRG-08] a create and a release delete before a marker start no push while the hour of creates has no place (invalid)', async () => {
    const rig = rigOf(folder);
    await rig.done(rig.port.postComment(7, 'one'));
    await rig.done(rig.port.postComment(7, 'two'));
    expect(await rig.done(rig.port.createRef(REF, SHA, 1))).toBe('failure:rate-limited:lane');
    expect(await rig.done(rig.port.deleteRef(REF, 1))).toBe('failure:rate-limited:lane');
    expect(rig.asked).toStrictEqual([]);
    expect(rig.port.laneReport?.()).toMatchObject({ refused: 2 });
    expect(await rig.done(rig.port.createRef(REF, SHA))).toBe('ok:created');
  });

  it('[CRG-09] a gate branch and a test branch go through git, and any other branch goes to the API (valid, invalid)', async () => {
    const rig = rigOf(folder);
    expect(await rig.done(rig.port.deleteRef('zf-gates/red/issue-7'))).toBe('ok:deleted');
    expect(await rig.done(rig.port.deleteRef('zf-tests/ze/w/one/1/issue-7'))).toBe('ok:deleted');
    expect(rig.spawned).toStrictEqual([]);
    expect(await rig.done(rig.port.deleteRef('issue-7'))).toBe('ok:deleted');
    expect(rig.asked).toHaveLength(2);
    expect(rig.spawned).toHaveLength(1);
  });

  it('[CRG-10] a port with no git writes uses the API, and a call that never left writes no note (valid, invalid)', async () => {
    const rig = rigOf(folder, false);
    expect(await rig.done(rig.port.createRef(REF, SHA))).toBe('ok:created');
    expect(rig.notes).toStrictEqual([
      { op: 'create', by: 'api', ref: REF, answer: 'created', ms: 0 },
    ]);
    rig.answers.push({ code: 1, stdout: '', stderr: 'gh: Server Error (HTTP 502)' });
    expect(await rig.done(rig.port.deleteRef(REF))).toBe('failure:ambiguous-write');
    expect(rig.notes.at(-1)).toMatchObject({ by: 'api', answer: 'ambiguous-write' });
    rig.port.pauseUntil?.({ core: START + 5000 });
    expect(await rig.done(rig.port.deleteRef(REF))).toBe('failure:rate-limited:paused');
    expect(rig.notes).toHaveLength(2);
    const plain = claimRefWriter();
    expect(plain.takes(REF, 'create')).toBe(false);
    const none = await run(plain.remove(REF));
    expect(none.kind === 'ok' ? none.value : none.kind).toStrictEqual({
      kind: 'api',
      why: undefined,
    });
  });

  it('[CRG-12] with creates by the API the create of a claim ref goes to the API, its delete goes through git at the commit of the create, and a gate branch stays with git (valid)', async () => {
    const rig = rigOf(folder, true, true);
    rig.answers.push({ code: 0, stdout: '{}', stderr: '' }, EXISTS);
    expect(await rig.done(rig.port.createRef('claim/red-7', SHA))).toBe('ok:created');
    expect(await rig.done(rig.port.deleteRef('claim/red-7'))).toBe('ok:deleted');
    expect(await rig.done(rig.port.createRef('claim/red-8', SHA))).toBe('ok:exists');
    expect(rig.asked).toStrictEqual([{ ref: REF, sha: SHA }]);
    expect(rig.spawned).toHaveLength(2);
    expect(await rig.done(rig.port.createRef('zf-gates/green/issue-7', SHA))).toBe('ok:created');
    expect(rig.spawned).toHaveLength(2);
    expect(rig.notes.map((note) => note.by)).toStrictEqual(['api', 'git', 'api', 'git']);
  });

  it('[CRG-13] one ref is read by its exact name, and a longer name or an empty list reads as no ref (valid, invalid)', async () => {
    const rig = rigOf(folder, true, true);
    const row = (ref: string): string => `${JSON.stringify({ ref, object: { sha: SHA } })}\n`;
    const read = rig.port.refSha;
    if (read === undefined) return panic(new Error('the port reads no single ref'));
    const plain = (stdout: string): void => {
      rig.answers.push({ code: 0, stdout, stderr: '' });
    };
    plain(`${row(`${REF}1`)}${row(REF)}`);
    expect(await rig.done(read('claim/red-7'))).toBe(`ok:${SHA}`);
    plain(row(`${REF}1`));
    expect(await rig.done(read('claim/red-7'))).toBe('ok:undefined');
    plain('');
    expect(await rig.done(read(REF))).toBe('ok:undefined');
    expect(rig.spawned[0]).toContain('repos/octo/repo/git/matching-refs/heads/claim/red-7');
  });

  it('[CRG-14] an odd row or a refused read fails, and a port that does not create by the API reads no single ref (invalid, exceptional)', async () => {
    const rig = rigOf(folder, true, true);
    const read = rig.port.refSha;
    if (read === undefined) return panic(new Error('the port reads no single ref'));
    rig.answers.push({ code: 0, stdout: '{"ref":"x"}\n', stderr: '' });
    expect(await rig.done(read(REF))).toBe('failure:unrecognized');
    rig.answers.push({ code: 1, stdout: '', stderr: 'gh: Bad gateway (HTTP 502)' });
    expect(await rig.done(read(REF))).toBe('failure:outage');
    expect(rigOf(folder).port.refSha).toBeUndefined();
  });

  it('[CRG-11] a ref that one view of the port made is deleted at its commit by another view (valid)', async () => {
    const rig = rigOf(folder);
    const { first } = rig.port;
    if (first !== undefined) await rig.done(first.createRef(REF, SHA));
    await rig.done(rig.port.deleteRef(REF));
    expect(rig.asked).toStrictEqual([
      { ref: REF, sha: SHA },
      { ref: REF, sha: SHA },
    ]);
  });
});
