import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { ToolStartsConfig } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput, HeavyJobs } from '@better-effect/zf-ports';
import {
  NX_ENTRY,
  NX_GRAPH,
  PNPM_STATE,
  directNxInput,
  installIsCurrent,
  toolStartJobs,
  toolStarts,
} from '../src/tool-starts.ts';
import type { ToolFiles } from '../src/tool-starts.ts';

const TREE = '/tree';
const INSTALLED_AT = 1000;
const CONFIG: ToolStartsConfig = {
  directNx: true,
  directTargets: true,
  installFiles: ['lock.yaml'],
  nxFile: 'workspace.json',
};
const NX: ExecInput = {
  command: 'pnpm',
  args: ['nx', 'run', 'one:typecheck', '--output-style=static'],
  cwd: TREE,
  env: { A: 'a' },
  timeout: 60_000,
  heavy: true,
};
const DIRECT_NX = [`${TREE}/${NX_ENTRY}`, 'run', 'one:typecheck', '--output-style=static'];

const NO_REPORT = Object.freeze({ finished: 0, adopted: 0, stale: 0, ended: 0 });

function lintOf(...commands: readonly string[]) {
  return { executor: 'nx:run-commands', options: { commands, parallel: false } };
}

function filesOf(changed: Readonly<Record<string, number | undefined>> = {}): ToolFiles {
  const typecheck = { executor: 'nx:run-commands', options: { command: 'node tsc --build one' } };
  const targets = { typecheck, lint: lintOf('oxlint one', 'eslint one') };
  const texts: Readonly<Record<string, string>> = {
    [`${TREE}/${PNPM_STATE}`]: JSON.stringify({
      lastValidatedTimestamp: INSTALLED_AT,
      projects: { [TREE]: {}, [`${TREE}/one`]: {} },
    }),
    [`${TREE}/${NX_GRAPH}`]: JSON.stringify({ nodes: { one: { data: { root: 'one', targets } } } }),
    [`${TREE}/workspace.json`]: '{}',
    [`${TREE}/one/project.json`]: JSON.stringify({ targets }),
  };
  const times: Readonly<Record<string, number | undefined>> = {
    [`${TREE}/package.json`]: 1,
    [`${TREE}/one/package.json`]: 1,
    [`${TREE}/lock.yaml`]: 1,
    [`${TREE}/${NX_ENTRY}`]: 1,
    ...changed,
  };
  return { read: (file) => texts[file], changedAt: (file) => times[file] };
}

function execOf(codes: readonly number[] = []) {
  const seen: ExecInput[] = [];
  const exec: Exec = (input) =>
    op('fake-exec')(async () => {
      const code = codes[seen.length] ?? 0;
      seen.push(input);
      const name = input.args.find((word) => word.startsWith('/')) ?? '';
      return Promise.resolve({ code, stdout: `${name}\n`, stderr: '' });
    });
  return { seen, exec };
}

const lint = { ...NX, args: ['nx', 'run', 'one:lint', '--output-style=static'] };

describe('direct starts of tools: unit tests generated from this BDD description: Given a tree whose install is newer than each manifest, When the runner starts pnpm nx, Then with directNx it starts nx.js with the plugins inside (TLS-10), it starts pnpm as before when a manifest changed, a file is missing, no install file is named or another program is asked for (TLS-11), and a detached job is started and collected with the same input (TLS-12); Given directTargets too, When one target of one project is asked for, Then its commands run one after the other and the first failure ends them (TLS-13), a typecheck that fails is judged by Nx (TLS-14), each other call goes to Nx (TLS-15), and a failure of the start is told (TLS-16); Given no key, Then the command does not change (TLS-17)', () => {
  it('[TLS-10] pnpm nx becomes nx.js with the plugins inside, also for a job with its own variables (valid)', () => {
    const place = { config: CONFIG, files: filesOf() };
    expect(directNxInput(place, { ...NX, ownEnv: { B: 'b' } })).toStrictEqual({
      ...NX,
      command: 'node',
      args: DIRECT_NX,
      env: { A: 'a', NX_ISOLATE_PLUGINS: 'false' },
      ownEnv: { B: 'b', NX_ISOLATE_PLUGINS: 'false' },
    });
  });

  it('[TLS-11] an install that is not proven current keeps pnpm (invalid)', () => {
    const newer = INSTALLED_AT + 1;
    const stale = [
      filesOf({ [`${TREE}/one/package.json`]: newer }),
      filesOf({ [`${TREE}/lock.yaml`]: newer }),
      filesOf({ [`${TREE}/package.json`]: undefined }),
      { ...filesOf(), read: () => undefined },
      { ...filesOf(), read: () => '{"projects":{},"lastValidatedTimestamp":9}' },
    ];
    for (const files of stale) {
      expect(installIsCurrent({ config: CONFIG, files }, TREE)).toBe(false);
      expect(directNxInput({ config: CONFIG, files }, NX)).toBe(NX);
    }
    const files = filesOf();
    expect(installIsCurrent({ config: { directNx: true }, files }, TREE)).toBe(false);
    const install = { ...NX, args: ['install'] };
    expect(directNxInput({ config: CONFIG, files }, install)).toBe(install);
    const noEntry = filesOf({ [`${TREE}/${NX_ENTRY}`]: undefined });
    expect(directNxInput({ config: CONFIG, files: noEntry }, NX)).toBe(NX);
  });

  it('[TLS-12] a detached job is collected with the input that started it (valid)', async () => {
    const { seen, exec } = execOf();
    const collected: ExecInput[] = [];
    const owner = { runId: 'r', runDir: '/r', slot: 'w', kind: 'gate' } as const;
    const jobs: HeavyJobs = {
      adoptJobs: () => op('adopt')(async () => Promise.resolve(NO_REPORT)),
      execFor: () => exec,
      collect: (_owner, input) =>
        op('collect')(async (): Promise<ExecOutput | undefined> => {
          collected.push(input);
          return Promise.resolve(undefined);
        }),
      running: () => [],
      keepChildren: () => undefined,
      close: () => op('close')(async () => Promise.resolve()),
    };
    const direct = toolStartJobs({ config: CONFIG, files: filesOf() }, jobs);
    await run(direct.execFor(owner)(NX));
    await run(direct.collect(owner, NX));
    expect(seen).toStrictEqual(collected);
    expect(seen[0]?.args).toStrictEqual(DIRECT_NX);
    expect(toolStartJobs({ config: {}, files: filesOf() }, jobs)).toBe(jobs);
  });

  it('[TLS-13] the commands of a target run in order and stop at the first failure (valid, invalid)', async () => {
    const good = execOf();
    const place = { config: CONFIG, files: filesOf() };
    const passed = await run(toolStarts(place, good.exec)(lint));
    expect(good.seen.map(({ command, args }) => [command, args[0]])).toStrictEqual([
      ['node', `${TREE}/node_modules/oxlint/bin/oxlint`],
      ['node', `${TREE}/node_modules/eslint/bin/eslint.js`],
    ]);
    expect(passed.kind === 'ok' && passed.value.stdout).toContain('> eslint one');
    const bad = execOf([2]);
    const failed = await run(toolStarts(place, bad.exec)(lint));
    expect(bad.seen).toHaveLength(1);
    expect(failed.kind === 'ok' && failed.value.code).toBe(1);
  });

  it('[TLS-14] a direct typecheck that fails runs again through Nx, whose answer counts (invalid)', async () => {
    const { seen, exec } = execOf([1, 0]);
    const ended = await run(toolStarts({ config: CONFIG, files: filesOf() }, exec)(NX));
    expect(seen.map(({ args }) => args[0])).toStrictEqual(['tsc', DIRECT_NX[0]]);
    expect(ended.kind === 'ok' && ended.value.code).toBe(0);
  });

  it('[TLS-15] other forms of the call go to Nx (invalid)', async () => {
    const others: readonly ExecInput[] = [
      { ...NX, args: ['nx', 'run-many', '-t', 'lint', '--output-style=static'] },
      { ...NX, args: [...lint.args, '--skip-nx-cache'] },
      { ...NX, args: ['nx', 'run', 'one:lint:fix', '--output-style=static'] },
      { ...NX, args: ['nx', 'run', 'two:lint', '--output-style=static'] },
      { ...lint, logFile: '/log' },
    ];
    for (const input of others) {
      const { seen, exec } = execOf();
      await run(toolStarts({ config: CONFIG, files: filesOf() }, exec)(input));
      expect(seen.map(({ args }) => args[0])).toStrictEqual([DIRECT_NX[0]]);
    }
  });

  it('[TLS-16] a start that fails gives its failure (exceptional)', async () => {
    const failure = new ExecError({ message: 'no node', command: [], reason: 'not-installed' });
    const exec: Exec = () =>
      op<{ errors: ExecError }>('no-start')(async (ctx) => Promise.resolve(ctx.fail(failure)));
    const ended = await run(toolStarts({ config: CONFIG, files: filesOf() }, exec)(lint));
    expect(ended.kind === 'failure' && ended.error).toBe(failure);
  });

  it('[TLS-17] with no key the command is the same (valid)', async () => {
    const { seen, exec } = execOf();
    await run(toolStarts({ config: {}, files: filesOf() }, exec)(NX));
    expect(seen).toStrictEqual([NX]);
  });
});
