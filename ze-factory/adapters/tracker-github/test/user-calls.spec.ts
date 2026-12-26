import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { err, ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput, TrackerPort } from '@better-effect/zf-ports';
import { httpExec } from '../src/http-exec.ts';
import { trackerPort } from '../src/tracker-port.ts';
import { splitRun } from '../src/user-calls.ts';

const REFUSED = 'Resource not accessible by integration';
const WORKFLOW = 'refusing to allow a GitHub App to create or update workflow `.github/x.yml`';
const SHA = 'a'.repeat(40);
const lab = { folder: '' };

beforeAll(() => {
  lab.folder = mkdtempSync(path.join(tmpdir(), 'ad-user-calls-'));
});

afterAll(() => {
  rmSync(lab.folder, { recursive: true, force: true });
});

type Who = 'app' | 'user';
type Write = (port: TrackerPort) => Op<unknown, TrackerError>;

const WRITES: Readonly<Record<string, Write>> = {
  'a comment': (port) => port.postComment(7, 'text'),
  'an edit of a comment': (port) => port.editComment(9, 'text'),
  'the end of a comment': (port) => port.deleteComment(9),
  'a new issue': (port) => port.fileIssue({ title: 't', body: 'b', labels: ['l'] }),
  'an issue body': (port) => port.editIssueBody(7, 'text'),
  'a closed issue': (port) => port.closeIssue(7, 'completed'),
  'a new label': (port) => port.addLabel(7, 'l'),
  'an old label': (port) => port.removeLabel(7, 'l'),
  'a swap of labels': (port) => port.swapLabel(7, 'a', 'b'),
  'a sub-issue': (port) => port.addSubIssue(7, 8),
  'a dependency': (port) => port.addDependency(7, 8),
  'the end of a dependency': (port) => port.removeDependency(7, 8),
  'the labels of a pull': (port) => port.labelPull(7, { add: ['l'], remove: [] }),
  'a pull body': (port) => port.editPullBody(7, 'text'),
  'a ready pull': (port) => port.markReady(7),
  'a draft pull': (port) => port.convertToDraft(7),
  'a review': (port) => port.postReview(7, '{}'),
  'a dismissed review': (port) => port.dismissReview(7, 1, 'text'),
  'a reply': (port) => port.replyThread('t', 'text'),
  'a resolved thread': (port) => port.resolveThread('t'),
  'an open thread': (port) => port.unresolveThread('t'),
  'the verdict status': (port) => port.setVerdictStatus(SHA, 'success', 'text'),
  'the failed jobs again': (port) => port.rerunFailedJobs(5),
  'the verdict job again': (port) => port.rerunVerdict(7, '5'),
  'a claim ref': (port) => port.createRef('claim/red-7', SHA),
  'the end of a claim ref': (port) => port.deleteRef('claim/red-7'),
};

interface Sent {
  readonly who: Who;
  readonly args: readonly string[];
}

function rigOf(refusal: ExecOutput, wrap: (exec: Exec) => Exec = (exec) => exec) {
  const sent: Sent[] = [];
  const execAs =
    (who: Who): Exec =>
    ({ args }: ExecInput) => {
      sent.push({ who, args });
      const answer = who === 'app' ? refusal : { code: 0, stdout: '5', stderr: '' };
      return async () => Promise.resolve(ok(answer));
    };
  const port = trackerPort({
    repository: 'octo/repo',
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: lab.folder,
    exec: wrap(execAs('app')),
    trustedLogins: [],
    restAssign: true,
    app: { userExec: execAs('user'), actor: () => 'octo' },
  });
  return { port, sent };
}

function stderrOf(stderr: string): ExecOutput {
  return { code: 1, stdout: '', stderr };
}

function verbOf(args: readonly string[]): readonly string[] {
  return args.filter((arg) => !arg.includes(lab.folder));
}

describe('the calls that the user token takes over: unit tests generated from this BDD description: Given a runner with an App, When GitHub refuses a write to the App, Then the same write goes out once more with the user token, for each kind of write and for both clients, and a refusal of another kind stays the answer', () => {
  it('[GHU-01] each kind of write that GitHub refuses to an App is sent once with the user token (valid)', async () => {
    for (const [name, write] of Object.entries(WRITES)) {
      const { port, sent } = rigOf(stderrOf(`gh: ${REFUSED} (HTTP 403)`));
      await run(write(port));
      const [first, second] = sent.slice(-2);
      expect([name, first?.who, second?.who]).toStrictEqual([name, 'app', 'user']);
      expect(verbOf(second?.args ?? []), name).toStrictEqual(verbOf(first?.args ?? []));
      expect(
        sent.filter(({ who }) => who === 'user'),
        name,
      ).toHaveLength(sent.length / 2);
    }
  });

  it('[GHU-02] a new pull request goes out only with the user token, so its author is a person (valid)', async () => {
    const { port, sent } = rigOf(stderrOf('not used'));
    await run(port.openPull({ branch: 'issue-7', title: 't', body: 'b', draft: true }));
    expect(sent.map(({ who }) => who)).toStrictEqual(['user']);
  });

  it('[GHU-03] a write of the client in the process that is refused is sent once with the user token (valid)', async () => {
    const writes: readonly Write[] = [
      (port) => port.postComment(7, 'text'),
      (port) => port.createRef('claim/red-7', SHA),
      (port) => port.assign(7),
    ];
    for (const write of writes) {
      let requests = 0;
      const { port, sent } = rigOf(stderrOf('not used'), (exec) =>
        httpExec(exec, {
          enabled: () => true,
          writes: () => true,
          rotates: () => true,
          token: () => async () => Promise.resolve(ok('app-token')),
          call: () => {
            requests += 1;
            const text = JSON.stringify({ message: REFUSED });
            const answer = { status: 403, statusText: 'Forbidden', headers: [], text } as const;
            return async () => Promise.resolve(ok(answer));
          },
        }),
      );
      await run(write(port));
      expect([requests, ...sent.map(({ who }) => who)]).toStrictEqual([1, 'user']);
    }
  });

  it('[GHU-04] a refused workflow file and a refusal that is not on the first line also go to the user (exceptional)', async () => {
    for (const text of [
      `gh: ${WORKFLOW} without \`workflows\` permission (HTTP 422)`,
      `X could not edit the issue\nGraphQL: ${REFUSED} (updateIssue)`,
    ]) {
      const { port, sent } = rigOf(stderrOf(text));
      expect((await run(port.addLabel(7, 'l'))).kind).toBe('ok');
      expect(sent.map(({ who }) => who)).toStrictEqual(['app', 'user']);
    }
  });

  it('[GHU-05] another refusal, a lost answer and a wrong state are not sent again (invalid)', async () => {
    for (const text of [
      'gh: Forbidden (HTTP 403)',
      'gh: Validation Failed (HTTP 422)',
      'gh: Bad Gateway (HTTP 502)',
    ]) {
      const { port, sent } = rigOf(stderrOf(text));
      expect((await run(port.closeIssue(7, 'completed'))).kind).toBe('failure');
      expect(sent.map(({ who }) => who)).toStrictEqual(['app']);
    }
  });

  it('[GHU-06] a refusal of the user token is the answer and is not sent a third time, and a defect stays a defect (exceptional)', async () => {
    let calls = 0;
    const refused = (): Op<string, TrackerError> => {
      calls += 1;
      const error = {
        message: REFUSED,
        class: 'permission-denied',
        status: 403,
        write: true,
      } as const;
      return async () => Promise.resolve(err(new TrackerError(error)));
    };
    const failed = await run(splitRun(refused, refused)(['api', 'x'], { write: true }));
    expect([failed.kind, calls]).toStrictEqual(['failure', 2]);
    const broken = op('broken')(async () => Promise.reject(new TypeError('broken')));
    const ended = await run(splitRun(() => broken, refused)(['api', 'x'], { write: true }));
    expect([ended.kind, calls]).toStrictEqual(['defect', 2]);
  });
});
