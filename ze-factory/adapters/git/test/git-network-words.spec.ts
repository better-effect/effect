import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { HARDENED_WORDS, gitPort } from '../src/index.ts';
import { networkWordsOf } from '../src/git-hardened.ts';
import { SSH_ALIVE_OPTIONS, withAliveOptions } from '../src/git-network.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const DIRECT_GIT = '/Applications/Xcode.app/Contents/Developer/usr/bin';
const LOW_SPEED = ['-c', 'http.lowSpeedLimit=1000', '-c', 'http.lowSpeedTime=60'];
const ALIVE = SSH_ALIVE_OPTIONS.map(([key, value]) => `-o ${key}=${value}`).join(' ');

function quick(lab: Lab): Lab {
  const direct = existsSync(`${DIRECT_GIT}/git`)
    ? { PATH: `${DIRECT_GIT}:${lab.env['PATH'] ?? ''}` }
    : {};
  return { ...lab, env: { ...lab.env, ...direct } };
}

function answering(real: Exec, only: string, answer: (input: ExecInput) => Exec): Exec {
  return (input) => (input.args.includes(only) ? answer(input)(input) : real(input));
}

function emptyAnswer(): Exec {
  return () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' }));
}

function failingWith(reason: ExecError['reason'], message: string): Exec {
  return () =>
    op<{ errors: ExecError }>('failing')(async (ctx) =>
      Promise.resolve(ctx.fail(new ExecError({ message, command: ['git'], reason }))),
    );
}

function messageOf(result: {
  readonly kind: string;
  readonly error?: { readonly message: string };
}): string {
  return result.kind === 'failure' ? (result.error?.message ?? '') : result.kind;
}

describe('git network words: unit tests generated from this BDD description: Given network calls of a runner that works for months on laptops that sleep and change network, When a call is built and when it ends by a time limit, Then an ssh command gets the keepalive and connect options it does not have yet and a program that is no ssh is left alone (ZGU-01, ZGU-02), an https call gets the low speed words once (ZGU-03, ZGU-04), the ssh url, https url and plain calls carry the right words (ZGU-04, ZGU-05) and a time limit gives a message with timed out that a retry rule can read, while any other exec failure does not (ZGU-06, ZGU-07, ZGU-08)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = quick(makeLab());
  });
  afterEach(() => {
    dropLab(lab);
  });

  it('[ZGU-01] an ssh command gets the three options that it lacks, and one that has an option keeps its own value in any letter case (valid)', () => {
    expect(withAliveOptions('ssh')).toBe(`ssh ${ALIVE}`);
    expect(withAliveOptions('/usr/bin/ssh -i /k')).toBe(`/usr/bin/ssh -i /k ${ALIVE}`);
    expect(withAliveOptions('ssh -o ServerAliveInterval=5')).toBe(
      'ssh -o ServerAliveInterval=5 -o ServerAliveCountMax=4 -o ConnectTimeout=20',
    );
    expect(withAliveOptions('ssh -o serveraliveinterval=5 -o ServerAliveCountMax=1')).toBe(
      'ssh -o serveraliveinterval=5 -o ServerAliveCountMax=1 -o ConnectTimeout=20',
    );
    const full = `ssh ${ALIVE}`;
    expect(withAliveOptions(full)).toBe(full);
  });

  it('[ZGU-02] a command that is no ssh program, a script path and an empty command are left as they are (invalid)', () => {
    for (const command of ['/bin/evil', '/tmp/ssh-wrapper.sh -x', 'sshpass -p x ssh', '', '  ']) {
      expect(withAliveOptions(command)).toBe(command);
    }
  });

  it('[ZGU-03] only an https call gets the low speed words, and a call that sets them keeps its own (valid, invalid)', () => {
    expect(networkWordsOf({ protocol: 'https' }, ['ls-remote'])).toStrictEqual(LOW_SPEED);
    expect(networkWordsOf({ protocol: 'ssh' }, ['ls-remote'])).toStrictEqual([]);
    expect(networkWordsOf({ protocol: 'file' }, ['ls-remote'])).toStrictEqual([]);
    expect(networkWordsOf(undefined, ['status'])).toStrictEqual([]);
    expect(networkWordsOf({ protocol: 'https' }, ['http.lowSpeedLimit=5'])).toStrictEqual([]);
  });

  it(
    '[ZGU-04] an https call carries the low speed words and an ssh call the options of the keepalive in its ssh command (valid)',
    async () => {
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      const calls: ExecInput[] = [];
      const record: Exec = (input) => {
        calls.push(input);
        return emptyAnswer()(input);
      };
      const exec = answering(realExec(lab.env), 'ls-remote', () => record);
      const https = gitPort({
        mainClone: main,
        exec,
        env: lab.env,
        network: { kind: 'url', url: 'https://github.com/o/r.git' },
      });
      await run(https.remoteHead('main'));
      const web = calls.at(-1);
      expect(web?.args.join(' ')).toContain(LOW_SPEED.join(' '));
      expect(web?.args.filter((word) => word === 'http.lowSpeedLimit=1000')).toHaveLength(1);
      const verb = web?.args.indexOf('ls-remote') ?? -1;
      const at = web?.args.indexOf('http.lowSpeedLimit=1000') ?? -1;
      expect(at).toBeGreaterThan(HARDENED_WORDS.length - 1);
      expect(at).toBeLessThan(verb);
      const ssh = gitPort({
        mainClone: main,
        exec,
        env: { ...lab.env, GIT_SSH_COMMAND: 'ssh -i /k' },
        network: { kind: 'url', url: 'git@github.com:o/r.git' },
      });
      await run(ssh.remoteHead('main'));
      const secure = calls.at(-1);
      expect(secure?.env?.['GIT_SSH_COMMAND']).toBe(`ssh -i /k ${ALIVE}`);
      expect(secure?.args.join(' ')).not.toContain('lowSpeed');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGU-05] an ssh url with no ssh command anywhere gets the plain ssh with the options, and a file url gets no word of either kind (valid)',
    async () => {
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      const calls: ExecInput[] = [];
      const record: Exec = (input) => {
        calls.push(input);
        return emptyAnswer()(input);
      };
      const exec = answering(realExec(lab.env), 'ls-remote', () => record);
      const ssh = gitPort({
        mainClone: main,
        exec,
        env: lab.env,
        network: { kind: 'url', url: 'ssh://git@github.com/o/r.git' },
      });
      await run(ssh.remoteHead('main'));
      expect(calls.at(-1)?.env?.['GIT_SSH_COMMAND']).toBe(`ssh ${ALIVE}`);
      const file = gitPort({
        mainClone: main,
        exec,
        env: lab.env,
        network: { kind: 'url', url: '/tmp/none.git' },
      });
      await run(file.remoteHead('main'));
      const plain = calls.at(-1);
      expect(plain?.env?.['GIT_SSH_COMMAND']).toBeUndefined();
      expect(plain?.args.join(' ')).not.toContain('lowSpeed');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGU-06] an exec time limit gives a message with timed out, the cause and the ending that older callers read (exceptional)',
    async () => {
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      const exec = answering(realExec(lab.env), 'ls-remote', () =>
        failingWith('timeout', 'git: no end after 120000 ms'),
      );
      const port = gitPort({
        mainClone: main,
        exec,
        env: lab.env,
        network: { kind: 'url', url: '/tmp/none.git' },
      });
      const text = messageOf(await run(port.remoteHead('main')));
      expect(text).toContain('timed out');
      expect(text).toMatch(/timed? ?out/iu);
      expect(text).toMatch(/: no end after 120000 ms$/u);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGU-07] an exec failure that is no time limit has no timed out text (invalid)',
    async () => {
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      const exec = answering(realExec(lab.env), 'ls-remote', () =>
        failingWith('failed', 'git: spawn failed'),
      );
      const port = gitPort({
        mainClone: main,
        exec,
        env: lab.env,
        network: { kind: 'url', url: '/tmp/none.git' },
      });
      const text = messageOf(await run(port.remoteHead('main')));
      expect(text).toContain('spawn failed');
      expect(text).not.toContain('timed out');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGU-08] a push that the exec ends as hung gives push-timeout like one that has no end (exceptional)',
    async () => {
      const main = repo(lab, 'main');
      const sha = commit(lab, main, 'f.txt', 'one\n', 'first');
      const exec = answering(realExec(lab.env), 'push', () =>
        failingWith('timeout', 'git: hung: no process of its tree changed in 5 ms'),
      );
      const port = gitPort({
        mainClone: main,
        exec,
        env: lab.env,
        network: { kind: 'url', url: '/tmp/none.git' },
      });
      expect(messageOf(await run(port.pushSha({ sha, branch: 'issue-7' })))).toBe('push-timeout');
    },
    LAB_TEST_MS,
  );
});
