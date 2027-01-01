import { causeOf, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { describe, expect, it } from '@rstest/core';
import { copyIgnored } from '../src/airlocks/checkout.ts';
import { CHILD_CHECK_OUTPUT_LIMIT, childCheck } from '../src/check/child-check.ts';
import { runAgentStep } from '../src/check/fix-agent-loop.ts';
import type { AgentRun, ScopedCheck } from '../src/check/fix-agent-loop.ts';
import { checkDuplicates } from '../src/check/jscpd.ts';
import { applyDependencies } from '../src/deps.ts';
import { runInit } from '../src/init/stage.ts';
import { runPolish } from '../src/polish.ts';
import type { PolishHarness } from '../src/polish.ts';
import type { Ports } from '../src/ports.ts';
import { preflight } from '../src/preflight.ts';
import { formatFiles } from '../src/tidy.ts';
import type { CheckFinding, ProjectInfo } from '../src/types.ts';
import { addBeforeWorktree } from '../src/worktree.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { ON, fake } from './support/polish-fake.ts';
import type { SignalExec, SignalGit, SignalRequest } from './support/signal-ports.ts';

const CWD = '/work/app';
const STOP = new Error('stop now');

const PROJECT: ProjectInfo = {
  cwd: CWD,
  tsconfig: `${CWD}/tsconfig.json`,
  packageJSON: {},
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
};

const FINDING: CheckFinding = { rule: 'CK-01', file: 'src/a.ts', line: 1, message: 'first' };
const REPORT = JSON.stringify({ presets: ['strict'], findings: [FINDING] });

type Inside = (signal: AbortSignal | undefined) => void;

async function receivedIn(build: (inside: Inside) => Op<unknown>): Promise<boolean | undefined> {
  const controller = cancellation();
  let received: boolean | undefined;
  const inside: Inside = (signal) => {
    if (controller.signal.aborted) return;
    controller.abort(STOP);
    received = signal?.aborted;
  };
  const result = await run(build(inside), {}, { signal: controller.signal });
  if (result.kind !== 'ok' && !controller.signal.aborted) return panic(causeOf(result));
  return received;
}

function execIn(world: FakeWorld, prefix: string, inside: Inside): SignalExec {
  return {
    run: async (command, args, cwd, options) => {
      if ([command, ...args].join(' ').startsWith(prefix)) inside(options?.signal);
      return world.ports.exec.run(command, args, cwd);
    },
  };
}

function gitIn(target: keyof SignalGit, inside: Inside): SignalGit {
  return {
    isClean: async (_cwd, options) => {
      if (target === 'isClean') inside(options?.signal);
      return Promise.resolve(true);
    },
    headSha: async (_cwd, options) => {
      if (target === 'headSha') inside(options?.signal);
      return Promise.resolve('abc1234');
    },
  };
}

function harnessIn(base: PolishHarness, inside: Inside): PolishHarness {
  return {
    ...base,
    fix: async (request: SignalRequest) => {
      inside(request.signal);
      return Promise.resolve();
    },
  };
}

const polishIn = (inside: Inside) => {
  const { deps } = fake({ initial: 3, scripts: [] });
  return runPolish(ON, { ...deps, harness: harnessIn(deps.harness, inside) });
};

const reportingPorts = (): Ports =>
  fakeWorld({ exec: () => ({ code: 0, stdout: REPORT, stderr: '' }) }).ports;

function agentStep(
  git: SignalGit,
  harness: PolishHarness,
  ports: Ports = reportingPorts(),
): Op<readonly string[]> {
  const agentRun: AgentRun = {
    project: PROJECT,
    repository: { root: CWD, prefix: '', dependencies: [] },
    options: { strict: false, json: false },
    ports: { ...ports, git },
    harness,
    agent: 'claude',
    flags: '',
    scope: [],
    allowed: [],
    companions: [],
    companionRules: {},
    blockedRules: new Set<string>(),
    runCheck: childCheck,
    tools: {
      realpath: async (path) => Promise.resolve(path),
      linkDir: async () => Promise.resolve(),
    },
  };
  const first: ScopedCheck = {
    result: {
      findings: [FINDING],
      warnings: [],
      clean: false,
      presets: ['strict'],
      progress: { files: 0, filesWithEffect: 0 },
      exitCode: 1,
    },
    findings: [FINDING],
    total: 1,
  };
  return runAgentStep(agentRun, first);
}

const scriptedHarness = (): PolishHarness => fake({ initial: 1, scripts: [] }).deps.harness;

describe('each op passes the signal of its run to its port calls', () => {
  it('[FRS-1] childCheck gives the process call the signal and keeps the output limit', async () => {
    const stdout = JSON.stringify({ presets: ['strict'], findings: [] });
    const world = fakeWorld({ exec: () => ({ code: 0, stdout, stderr: '' }) });
    const limits: (number | undefined)[] = [];

    const received = await receivedIn((inside) => {
      const exec: SignalExec = {
        run: async (command, args, cwd, options) => {
          limits.push(options?.maxBuffer);
          inside(options?.signal);
          return world.ports.exec.run(command, args, cwd);
        },
      };
      return childCheck(PROJECT, { strict: false, json: false }, { ...world.ports, exec });
    });

    expect([received, ...limits]).toStrictEqual([true, CHILD_CHECK_OUTPUT_LIMIT]);
  });

  it('[FRS-2] checkDuplicates gives the jscpd process call the signal', async () => {
    const world = fakeWorld({
      files: { [`${CWD}/src/a.ts`]: '' },
      exec: () => ({ code: 127, stdout: '', stderr: '' }),
    });

    const received = await receivedIn((inside) =>
      checkDuplicates(PROJECT, { ...world.ports, exec: execIn(world, '', inside) }),
    );

    expect(received).toBe(true);
  });

  it('[FRS-3] applyDependencies gives the install process call the signal', async () => {
    const world = fakeWorld({ files: { [`${CWD}/package.json`]: '{}\n' } });
    const plan = { packageJsonPath: 'package.json', changes: [], install: true };

    const received = await receivedIn((inside) =>
      applyDependencies(PROJECT, plan, { ...world.ports, exec: execIn(world, '', inside) }),
    );

    expect(received).toBe(true);
  });

  it('[FRS-4] formatFiles gives the formatter process call the signal', async () => {
    const world = fakeWorld({ files: { [`${CWD}/node_modules/.bin/oxfmt`]: '' } });

    const received = await receivedIn((inside) =>
      formatFiles(CWD, ['src/a.ts'], { ...world.ports, exec: execIn(world, '', inside) }),
    );

    expect(received).toBe(true);
  });

  it('[FRS-5] preflight gives both git reads the signal', async () => {
    const world = fakeWorld();
    const read = async (target: keyof SignalGit): Promise<boolean | undefined> =>
      receivedIn((inside) => preflight(PROJECT, { ...world.ports, git: gitIn(target, inside) }));

    const received = [await read('isClean'), await read('headSha')];

    expect(received).toStrictEqual([true, true]);
  });

  it('[FRS-6] addBeforeWorktree gives the HEAD read, the worktree add and the install the signal', async () => {
    const world = fakeWorld();
    const head = await receivedIn((inside) =>
      addBeforeWorktree(CWD, { ...world.ports, git: gitIn('headSha', inside) }),
    );
    const call = async (prefix: string): Promise<boolean | undefined> =>
      receivedIn((inside) =>
        addBeforeWorktree(CWD, { ...world.ports, exec: execIn(world, prefix, inside) }),
      );

    const received = [head, await call('git worktree add'), await call('pnpm install')];

    expect(received).toStrictEqual([true, true, true]);
  });

  it('[FRS-7] runPolish gives the fix request the signal', async () => {
    const received = await receivedIn(polishIn);

    expect(received).toBe(true);
  });

  it('[FRS-8] runAgentStep gives both git reads and the fix request the signal', async () => {
    const read = async (target: keyof SignalGit): Promise<boolean | undefined> =>
      receivedIn((inside) => agentStep(gitIn(target, inside), scriptedHarness()));
    const clean = await read('isClean');
    const head = await read('headSha');
    const fix = await receivedIn((inside) =>
      agentStep(fakeWorld().ports.git, harnessIn(scriptedHarness(), inside)),
    );

    expect([clean, head, fix]).toStrictEqual([true, true, true]);
  });
});

function gitAnswer(args: readonly string[]): string {
  if (args.includes('--ignored')) return 'package.json\0';
  return args[0] === 'diff' ? ':100644 100644 a b M\0src/a.ts\0' : 'tree';
}

async function copyStoppedBy(reason: Error): Promise<readonly unknown[]> {
  const root = process.cwd();
  const controller = cancellation();
  const copying = copyIgnored(root, root, ['package.json'], controller.signal);
  controller.abort(reason);
  const copied = await copying;
  return copied.kind === 'ok' ? [copied.kind] : [copied.kind, causeOf(copied) === reason];
}

describe('an op keeps its ending when the run stops or the file system port breaks', () => {
  it('[FRS-4454-1] [regression] checkDuplicates removes its output folder after an abort', async () => {
    const controller = cancellation();
    const world = fakeWorld({
      files: { [`${CWD}/src/a.ts`]: '' },
      exec: () => {
        controller.abort(STOP);
        return panic(STOP);
      },
    });
    const removed: string[] = [];
    const remove = async (path: string): Promise<void> => {
      removed.push(path);
      return Promise.resolve();
    };
    const ports: Ports = { ...world.ports, fs: { ...world.ports.fs, remove } };

    const ended = await run(checkDuplicates(PROJECT, ports), {}, { signal: controller.signal });

    const ending = ended.kind === 'ok' ? [ended.kind] : [ended.kind, causeOf(ended)];
    expect([...ending, ...removed]).toStrictEqual(['aborted', STOP, `${CWD}/.be-jscpd`]);
  });

  it('[FRS-4454-2] runInit names an abort of the git call as the cause of its stop', async () => {
    const controller = cancellation();
    const world = fakeWorld({
      files: { [`${CWD}/package.json`]: '{"name":"app"}' },
      exec: ({ args }) => {
        if (!args.includes('check-ignore')) return { code: 0, stdout: '', stderr: '' };
        controller.abort(STOP);
        return panic(STOP);
      },
    });
    const style = { importStyle: 'packages', extension: '.ts' } as const;

    const ended = await run(runInit(CWD, world.ports, style), {}, { signal: controller.signal });

    const ending = ended.kind === 'ok' ? [ended.kind, ended.value.stopped] : [ended.kind];
    expect(ending).toStrictEqual(['ok', { cause: STOP }]);
  });

  it('[FRS-4454-3] [regression] checkDuplicates keeps its answer when the port throws at the removal', async () => {
    const world = fakeWorld({ files: { [`${CWD}/src/a.ts`]: '' } });
    let gone = false;
    const ports: Ports = {
      ...world.ports,
      get fs() {
        return gone ? panic(new Error('the port is gone')) : world.ports.fs;
      },
      exec: {
        run: async () => {
          gone = true;
          return Promise.resolve({ code: 127, stdout: '', stderr: '' });
        },
      },
    };

    const ended = await run(checkDuplicates(PROJECT, ports));

    const rules = ended.kind === 'ok' ? ended.value.unavailable.map((entry) => entry.rule) : [];
    expect([ended.kind, ...rules]).toStrictEqual(['ok', 'jscpd/unavailable']);
  });

  it('[FRS-4454-4] copyIgnored names an abort with an ordinary error as aborted', async () => {
    expect(await copyStoppedBy(new Error('stop now'))).toStrictEqual(['aborted', true]);
  });

  it('[FRS-4454-5] copyIgnored names an abort with the code ENOENT as aborted', async () => {
    const reason = Object.assign(new Error('stop now'), { code: 'ENOENT' });

    expect(await copyStoppedBy(reason)).toStrictEqual(['aborted', true]);
  });

  it('[FRS-4454-6] runAgentStep passes an abort before the copy on and removes both checkouts', async () => {
    const controller = cancellation();
    const world = fakeWorld({
      exec: ({ args }) => {
        if (args.includes('--ignored')) controller.abort(STOP);
        return { code: 0, stdout: gitAnswer(args), stderr: '' };
      },
    });
    const readText = async (): Promise<string> => Promise.resolve('{}');
    const ports = { ...world.ports, fs: { ...world.ports.fs, readText } };
    const harness = harnessIn(scriptedHarness(), () => undefined);
    const step = agentStep(world.ports.git, harness, ports);

    const ended = await run(step, {}, { signal: controller.signal });

    const removed = world.execCalls.filter(({ args }) => args[1] === 'remove');
    const ending = ended.kind === 'ok' ? [ended.kind, ended.value] : [ended.kind, causeOf(ended)];
    expect([...ending, removed.length]).toStrictEqual(['aborted', STOP, 2]);
  });
});
