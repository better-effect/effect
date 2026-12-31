import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { op } from '@better-effect/kernel';
import { ExecError, GitError } from '@better-effect/zf-model';
import type { Exec, ExecInput, TrackerPort } from '@better-effect/zf-ports';
import { contractKnown } from '@better-effect/zf-testkit';
import type { ContractRig } from '@better-effect/zf-testkit';
import { trackerPort } from '../src/index.ts';
import type { RemoteRefs } from '../src/index.ts';
import { answerOf } from './github-gh-answers.ts';
import { REPOSITORY, newWorld } from './github-world.ts';

type FaultKind = 'transport' | 'malformed';

interface Armed {
  readonly kind: FaultKind;
  readonly hits: (line: string) => boolean;
}

export interface GithubRig extends ContractRig<TrackerPort> {
  readonly dispose: () => void;
}

const API = `repos/${REPOSITORY}`;

const TARGETS: Readonly<Record<string, (line: string) => boolean>> = Object.freeze({
  issue: (line) => /^api repos\/octo\/repo\/issues\/\d+$/u.test(line),
  postComment: (line) => /^api repos\/octo\/repo\/issues\/\d+\/comments -F /u.test(line),
  createRef: (line) => line.startsWith(`api ${API}/git/refs `),
  claimRefs: (line) => line.includes('ls-remote'),
  pull: (line) => /^api repos\/octo\/repo\/pulls\/\d+$/u.test(line),
  queueState: (line) => line.startsWith('api graphql '),
  enqueuePull: (line) => line.includes('--disable-auto'),
});

function armedFor(method: string, kind: FaultKind): Armed {
  return { kind, hits: TARGETS[method] ?? (() => true) };
}

function lineOf(input: ExecInput): string {
  const args = input.args.map((arg) => (arg.startsWith('query=') ? 'query=…' : arg));
  return args.join(' ');
}

export function githubContractRig(): GithubRig {
  const known = contractKnown();
  const world = newWorld(known);
  const folder = mkdtempSync(path.join(tmpdir(), 'ad-github-rig-'));
  let armed: Armed | undefined;
  const exec: Exec = (input) =>
    op<{ errors: ExecError }>('github-rig-exec')(async (ctx) => {
      const fault = armed?.hits(lineOf(input)) === true ? armed.kind : undefined;
      if (fault !== undefined) armed = undefined;
      if (fault === 'transport') {
        return ctx.fail(
          new ExecError({
            message: `fake timeout: ${input.command}`,
            command: [input.command],
            reason: 'timeout',
          }),
        );
      }
      if (fault === 'malformed')
        return Promise.resolve({ code: 0, stdout: 'not json', stderr: '' });
      return Promise.resolve(answerOf(world, input.args));
    });
  const remoteRefs: RemoteRefs = (pattern) =>
    op<{ errors: GitError }>('github-rig-remote-refs')(async (ctx) => {
      const fault = armed?.hits(`git ls-remote ${pattern}`) === true ? armed.kind : undefined;
      if (fault !== undefined) armed = undefined;
      if (fault === 'transport') {
        const message = 'git ls-remote: fatal: unable to access: Connection timed out';
        return ctx.fail(new GitError({ message, args: [], stderr: message }));
      }
      return Promise.resolve(
        fault === 'malformed'
          ? []
          : world.refs.filter((ref) => ref.startsWith('refs/heads/claim/')),
      );
    });
  const port = trackerPort({
    repository: REPOSITORY,
    trustedLogins: [],
    command: ['gh'],
    remoteRefs,
    bodyFolder: path.join(folder, 'bodies'),
    exec,
  });
  return {
    port,
    known,
    breakNext: (method) => {
      armed = armedFor(method, 'transport');
    },
    malformNext: (method) => {
      armed = armedFor(method, 'malformed');
    },
    dispose: () => {
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
