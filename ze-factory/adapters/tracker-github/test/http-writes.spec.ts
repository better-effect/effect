import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { err, ok, panic, run } from '@better-effect/kernel';
import { ExecError, TrackerError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput, TrackerPort } from '@better-effect/zf-ports';
import type { HTTPAnswer, HTTPRequest } from '../src/airlocks/http-call.ts';
import { httpExec } from '../src/http-exec.ts';
import { classOf, trackerPort } from '../src/index.ts';

const SHA = 'a'.repeat(40);
const REF = 'refs/heads/claim/red-7';
const FROM_GH: ExecOutput = { code: 0, stdout: '{"id":1,"url":"by gh"}', stderr: '' };
const CREATE = ['api', 'repos/o/r/git/refs', '-f', `ref=${REF}`, '-f', `sha=${SHA}`];

type Reply = HTTPAnswer | 'lost' | 'unsent' | 'never';

function answer(status: number, body: unknown): HTTPAnswer {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, statusText: 'Text', headers: [], text };
}

interface Rig {
  readonly exec: Exec;
  readonly port: TrackerPort;
  readonly requests: HTTPRequest[];
  readonly spawned: ExecInput[];
}

function rigOf(
  folder: string,
  replies: readonly Reply[],
  options: { reads?: boolean; writes?: boolean; token?: boolean; restAssign?: boolean } = {},
): Rig {
  const left = [...replies];
  const requests: HTTPRequest[] = [];
  const spawned: ExecInput[] = [];
  const down = (message: string): TrackerError =>
    new TrackerError({ message, class: 'outage', status: undefined, write: false });
  const inner: Exec = (input) => {
    spawned.push(input);
    return async () => Promise.resolve(ok(FROM_GH));
  };
  const exec = httpExec(inner, {
    enabled: () => options.reads ?? false,
    writes: () => options.writes ?? true,
    token: () => async () =>
      Promise.resolve(options.token === false ? err(down('x')) : ok('token-of-the-test')),
    call: (request) => {
      requests.push(request);
      const reply = left.shift() ?? 'lost';
      if (reply === 'never') return async () => Promise.withResolvers<never>().promise;
      if (reply === 'lost') return async () => Promise.resolve(err(down('no answer came')));
      if (reply === 'unsent') return async () => Promise.resolve(err(down('connection refused')));
      return async () => Promise.resolve(ok(reply));
    },
  });
  const port = trackerPort({
    repository: 'o/r',
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: folder,
    exec,
    trustedLogins: [],
    ...(options.restAssign === undefined ? {} : { restAssign: options.restAssign }),
  });
  return { exec, port, requests, spawned };
}

async function gh(rig: Rig, args: readonly string[], timeout = 5000): Promise<ExecOutput> {
  const done = await run(rig.exec({ command: 'gh', args, timeout }));
  return done.kind === 'ok' ? done.value : panic(done);
}

function bodyOf(request: HTTPRequest | undefined): unknown {
  return JSON.parse(request?.body ?? 'null');
}

describe('the claim writes in the process: unit tests generated from this BDD description: Given the three writes of a claim and a fake HTTP layer, When the switch for writes is on, Then the comment, the ref create and the assignee are posted over HTTP with no gh and give the answers that gh would give, any other write and a switch that is off go to gh, a refusal that wrote nothing may go to gh, and an answer that is lost after the send is an ambiguous write that is never sent twice', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'zf-http-writes-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[GHW-01] a comment is posted with the text of its body file, and its id and address come back (valid)', async () => {
    const rig = rigOf(folder, [answer(201, { id: 9, html_url: 'https://x.test/9', body: 'b' })]);
    const text = 'CLAIM "red" @me\nsecond line \u{1F512}';
    expect(await run(rig.port.postComment(7, text))).toStrictEqual(
      ok({ id: 9, url: 'https://x.test/9' }),
    );
    expect(rig.requests).toHaveLength(1);
    expect(rig.requests[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.github.com/repos/o/r/issues/7/comments',
    });
    expect(bodyOf(rig.requests[0])).toStrictEqual({ body: text });
    expect(rig.spawned).toStrictEqual([]);
    expect(readdirSync(folder)).toStrictEqual([]);
  });

  it('[GHW-02] a ref create gives created, and a ref that exists gives exists (valid, invalid)', async () => {
    const taken = answer(422, { message: 'Reference already exists' });
    const rig = rigOf(folder, [answer(201, { ref: REF }), taken]);
    expect(await run(rig.port.createRef('claim/red-7', SHA))).toStrictEqual(ok('created'));
    expect(await run(rig.port.createRef('claim/red-7', SHA))).toStrictEqual(ok('exists'));
    expect(bodyOf(rig.requests[0])).toStrictEqual({ ref: REF, sha: SHA });
    expect(rig.spawned).toStrictEqual([]);
  });

  it('[GHW-03] the assignee is posted by REST, and the own login is read once (valid)', async () => {
    const own = answer(200, { login: 'octo' });
    const rig = rigOf(folder, [own, answer(201, {}), answer(201, {})], {
      reads: true,
      restAssign: true,
    });
    for (const issue of [7, 8]) expect((await run(rig.port.assign(issue))).kind).toBe('ok');
    expect(rig.requests.map((each) => each.url.split('/repos/o/r/')[1])).toStrictEqual([
      undefined,
      'issues/7/assignees',
      'issues/8/assignees',
    ]);
    expect(bodyOf(rig.requests[1])).toStrictEqual({ assignees: ['octo'] });
    expect(rig.spawned).toStrictEqual([]);
  });

  it('[GHW-04] with no REST assignee the port edits the issue with gh as before (valid)', async () => {
    const rig = rigOf(folder, []);
    await run(rig.port.assign(7));
    expect(rig.spawned.map((each) => each.args)).toStrictEqual([
      ['issue', 'edit', '7', '-R', 'o/r', '--add-assignee', '@me'],
    ]);
  });

  it('[GHW-05] any other write, an odd field and a switch that is off go to gh with no request (invalid)', async () => {
    const calls: readonly (readonly string[])[] = [
      ['api', '-X', 'DELETE', 'repos/o/r/git/refs/heads/claim/red-7'],
      ['api', 'repos/o/r/issues', '-f', 'title=x'],
      ['api', 'repos/o/r/git/refs', '-f', `ref=${REF}`],
      ['api', 'repos/o/r/git/refs', '-f', `ref=${REF}`, '-f', `sha=${SHA}`, '-f', 'force=1'],
      ['api', 'repos/o/r/git/refs', '-F', `ref=${REF}`, '-f', `sha=${SHA}`],
      ['api', 'repos/o/r/issues/7/comments', '-f', 'body=@file'],
      ['api', 'repos/o/r/issues/7/comments'],
      ['api', '--paginate', ...CREATE.slice(1)],
      ['api', ...CREATE.slice(1), '--jq', '.[] | select(.a)'],
      ['issue', 'edit', '7'],
    ];
    const rig = rigOf(folder, []);
    for (const args of calls) expect(await gh(rig, args)).toBe(FROM_GH);
    expect(rig.requests).toStrictEqual([]);
    const off = rigOf(folder, [], { reads: true, writes: false });
    expect(await gh(off, CREATE)).toBe(FROM_GH);
    expect(off.requests).toStrictEqual([]);
  });

  it('[GHW-06] a refused token, a redirect, no token and a missing body file wrote nothing, so gh sends the write (exceptional)', async () => {
    const refused = rigOf(folder, [answer(401, { message: 'Bad credentials' }), answer(307, '')]);
    expect(await gh(refused, CREATE)).toBe(FROM_GH);
    expect(await gh(refused, CREATE)).toBe(FROM_GH);
    const bare = rigOf(folder, [], { token: false });
    expect(await gh(bare, CREATE)).toBe(FROM_GH);
    const missing = path.join(folder, 'missing.md');
    const comment = ['api', 'repos/o/r/issues/7/comments', '-F', `body=@${missing}`];
    const unread = rigOf(folder, []);
    expect(await gh(unread, comment)).toBe(FROM_GH);
    expect([bare.requests.length, unread.requests.length]).toStrictEqual([0, 0]);
  });

  it('[GHW-07] a lost answer, a server error and an answer that cannot be read are ambiguous, and gh never sends the write again (exceptional)', async () => {
    const file = path.join(folder, 'body.md');
    writeFileSync(file, 'text');
    const filter = ['--jq', '{id, url: .html_url}'];
    const comment = ['api', 'repos/o/r/issues/7/comments', '-F', `body=@${file}`, ...filter];
    const rig = rigOf(folder, ['lost', answer(502, 'bad gateway'), answer(201, 'not json')]);
    for (let at = 0; at < 3; at += 1) {
      const done = await gh(rig, comment);
      expect([done.code, classOf(done, true)]).toStrictEqual([1, 'ambiguous-write']);
    }
    expect(rig.requests).toHaveLength(3);
    expect(rig.spawned).toStrictEqual([]);
  });

  it('[GHW-08] a connection that was never made is an outage, not an ambiguous write (exceptional)', async () => {
    const rig = rigOf(folder, ['unsent']);
    expect(classOf(await gh(rig, CREATE), true)).toBe('outage');
    expect(rig.spawned).toStrictEqual([]);
  });

  it('[GHW-09] a write that reaches its time limit is ambiguous and starts no gh (exceptional)', async () => {
    const rig = rigOf(folder, ['never']);
    const done = await run(rig.exec({ command: 'gh', args: CREATE, timeout: 20 }));
    const error = done.kind === 'failure' ? done.error : undefined;
    expect(error).toBeInstanceOf(ExecError);
    expect(error === undefined ? '' : classOf(error, true)).toBe('ambiguous-write');
    expect(rig.spawned).toStrictEqual([]);
  });
});
