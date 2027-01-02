import { causeOf, op, panic, run } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import type { Cancellation } from '@better-effect/kernel/internal';
import { describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import type { FileChange, PolishGit, PolishHarness } from '../src/polish.ts';
import { launcherFor } from '../src/polish/launchers.ts';
import type { Ports } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradePolish } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import {
  hasFields,
  isBoolean,
  isNumber,
  isOptional,
  isRecord,
  isStringList,
  readJSON,
} from './support/json-read.ts';
import { valueOfOp } from './support/op-value.ts';
import type { SignalExec, SignalRequest } from './support/signal-ports.ts';
import {
  FAKE_BASE,
  INSTALLED,
  RECORD,
  fakeStages,
  formatterWorld,
} from './support/upgrade-format.ts';

const STOP = new Error('stop now');
const STOP_NOTE = 'aborted: stop now';
const RESTORE_NOTE =
  'Source files were rewritten and kept. To return to the original tree run `git restore .` and `git clean -fd` (or `git checkout .`).';
const CHANGE: FileChange = { file: 'src/a.ts', before: 'a', after: 'b' };
const TO_FIRST_FIX = ['check', 'head', 'version', 'changes', 'check', 'fix'];
const RECORD_STATUS = 'git status --porcelain';

interface LoopState {
  findings: number;
  pending: readonly FileChange[];
}

interface Script {
  readonly pending?: readonly FileChange[];
  readonly during?: (call: string) => void;
  readonly fix?: (request: SignalRequest, state: LoopState) => unknown;
}

interface Rig {
  readonly calls: string[];
  readonly requests: SignalRequest[];
  readonly state: LoopState;
  readonly harness: PolishHarness;
  readonly git: PolishGit;
}

function rig(script: Script): Rig {
  const calls: string[] = [];
  const requests: SignalRequest[] = [];
  const state: LoopState = { findings: 3, pending: script.pending ?? [] };
  const enter = (name: string): void => {
    calls.push(name);
    script.during?.(name);
  };
  const harness: PolishHarness = {
    name: 'codex',
    promptFile: 'p.md',
    promptHash: 'h',
    version: async () => {
      enter('version');
      return Promise.resolve('1');
    },
    fix: async (request: SignalRequest) => {
      requests.push(request);
      enter('fix');
      await script.fix?.(request, state);
    },
  };
  const git: PolishGit = {
    head: async () => {
      enter('head');
      return Promise.resolve('abc1234');
    },
    changes: async () => {
      enter('changes');
      return Promise.resolve(state.pending);
    },
    commit: async () => {
      enter('commit');
      state.pending = [];
      return Promise.resolve('def5678');
    },
    discard: async () => {
      enter('discard');
      state.pending = [];
      return Promise.resolve();
    },
  };
  return { calls, requests, state, harness, git };
}

async function endingOf(call: () => Promise<unknown>): Promise<unknown> {
  const result = await run(op('endingOf')(call));
  return result.kind === 'ok' ? { resolved: result.value } : causeOf(result);
}

interface Start {
  readonly ports: Ports;
  readonly polish: UpgradePolish;
  readonly signal: AbortSignal;
  readonly changed?: readonly string[];
}

async function polishRun(r: Rig, start: Start): Promise<unknown> {
  const stages = fakeStages(r.calls, r.state, {
    codemodChanged: start.changed ?? [],
    generated: [],
    install: INSTALLED,
  });
  return endingOf(async () =>
    valueOfOp(
      upgrade({ ...FAKE_BASE, stages, polish: start.polish }, start.ports, {
        signal: start.signal,
      }),
    ),
  );
}

const isStored = hasFields({
  exitCode: isNumber,
  filesRewritten: isBoolean,
  notes: isStringList,
});

function expectAbortRecord(w: FakeWorld, filesRewritten: boolean): void {
  const written = readJSON(w.files.get(RECORD) ?? '{}', isStored, 'upgrade.json');
  expect(written.exitCode).toBe(ExitCode.INTERNAL);
  expect(written.notes).toContain(STOP_NOTE);
  expect(written.filesRewritten).toBe(filesRewritten);
  expect(written.notes.includes(RESTORE_NOTE)).toBe(filesRewritten);
}

describe('upgrade abort in the polish loop: injected ports', () => {
  for (const [id, title, settle] of [
    ['UAP-1', 'resolves', () => undefined],
    ['UAP-2', 'rejects', () => panic(new Error('the harness stopped'))],
  ] as const) {
    it(`[${id}] a fix that ${title} after the abort is awaited and nothing follows it`, async () => {
      const w = formatterWorld([], []);
      const controller = cancellation();
      const r = rig({
        fix: async () => {
          controller.abort(STOP);
          await valueOfOp(op('next-tick')(async (ctx) => ctx.sleep(0, { signal: ctx.signal })));
          r.calls.push('fix settled');
          settle();
        },
      });

      const ending = await polishRun(r, {
        ports: w.ports,
        polish: { harness: r.harness, git: r.git },
        signal: controller.signal,
      });

      expect(ending).toBe(STOP);
      expect(r.requests[0]?.signal).toBe(controller.signal);
      expect(r.calls).toStrictEqual([...TO_FIRST_FIX, 'fix settled']);
    });
  }

  for (const [id, call, pending, calls] of [
    ['UAP-3', 'changes', [], ['check', 'head', 'version', 'changes']],
    ['UAP-4', 'commit', [CHANGE], ['check', 'head', 'version', 'changes', 'commit']],
    ['UAP-5', 'head', [], ['check', 'head']],
    ['UAP-6', 'discard', [], [...TO_FIRST_FIX, 'discard']],
  ] as const) {
    it(`[${id}] an abort in the ${call} call of the polish git starts no later call`, async () => {
      const w = formatterWorld([], []);
      const controller = cancellation();
      const r = rig({
        pending,
        during: (name) => {
          if (name === call) controller.abort(STOP);
        },
        fix: () => panic(new Error('the harness failed')),
      });

      const ending = await polishRun(r, {
        ports: w.ports,
        polish: { harness: r.harness, git: r.git },
        signal: controller.signal,
      });

      expect(ending).toBe(STOP);
      expect(r.calls).toStrictEqual(calls);
    });
  }
});

describe('upgrade abort in the polish loop: the record after a commit', () => {
  it('[UAP-7] an abort after the deterministic commit records the migrated files', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const r = rig({
      pending: [CHANGE],
      fix: () => {
        controller.abort(STOP);
      },
    });

    const ending = await polishRun(r, {
      ports: w.ports,
      polish: { harness: r.harness, git: r.git },
      signal: controller.signal,
      changed: ['src/a.ts'],
    });

    expect(ending).toBe(STOP);
    expect(r.calls).toStrictEqual([
      'check',
      'head',
      'version',
      'changes',
      'commit',
      'check',
      'fix',
    ]);
    expectAbortRecord(w, true);
  });

  it('[UAP-8] an abort in the first fix with no changed file records no rewritten files', async () => {
    const w = formatterWorld([], []);
    w.files.set(`${FAKE_BASE.cwd}/src/policies.ts`, 'export const network = {} as const;\n');
    const controller = cancellation();
    const r = rig({
      fix: () => {
        controller.abort(STOP);
      },
    });

    const ending = await polishRun(r, {
      ports: w.ports,
      polish: { harness: r.harness, git: r.git },
      signal: controller.signal,
    });

    expect(ending).toBe(STOP);
    expect(r.calls).toStrictEqual(TO_FIRST_FIX);
    expectAbortRecord(w, false);
  });

  it('[UAP-9] an abort in round 2 records the files that round 1 committed', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const r = rig({
      fix: ({ round }, state) => {
        if (round > 1) {
          controller.abort(STOP);
          return;
        }
        state.findings = 1;
        state.pending = [CHANGE];
      },
    });

    const ending = await polishRun(r, {
      ports: w.ports,
      polish: { harness: r.harness, git: r.git },
      signal: controller.signal,
    });

    expect(ending).toBe(STOP);
    expect(r.calls).toStrictEqual([...TO_FIRST_FIX, 'changes', 'check', 'commit', 'fix']);
    expectAbortRecord(w, true);
  });

  it('[UAP-10] a commit that aborts and rejects without a change records no rewritten files', async () => {
    const w = formatterWorld([], []);
    w.files.set(`${FAKE_BASE.cwd}/src/policies.ts`, 'export const network = {} as const;\n');
    const controller = cancellation();
    const r = rig({
      during: (name) => {
        if (name !== 'commit') return;
        controller.abort(STOP);
        panic(new Error('nothing to commit'));
      },
      fix: (_request, state) => {
        state.findings = 1;
      },
    });

    const ending = await polishRun(r, {
      ports: w.ports,
      polish: { harness: r.harness, git: r.git },
      signal: controller.signal,
    });

    expect(ending).toBe(STOP);
    expect(r.calls).toStrictEqual([...TO_FIRST_FIX, 'changes', 'check', 'commit']);
    expectAbortRecord(w, false);
  });
});

function gitExec(
  calls: string[],
  tree: { dirty: boolean },
  during: (line: string) => void,
): SignalExec {
  return {
    run: async (command, args) => {
      const line = [command, ...args].join(' ');
      calls.push(line);
      const stdout = line.startsWith('git status') && tree.dirty ? ' M src/a.ts\n' : '';
      if (line.startsWith('git commit') || line.startsWith('git restore')) tree.dirty = false;
      during(line);
      return Promise.resolve({ code: 0, stdout, stderr: '' });
    },
  };
}

const laterThan = (calls: readonly string[], prefix: string): readonly string[] =>
  calls
    .slice(calls.findIndex((call) => call.startsWith(prefix)) + 1)
    .filter((call) => call !== RECORD_STATUS);

async function abortedAdd(headFails: boolean) {
  const w = formatterWorld([], []);
  w.files.set(`${FAKE_BASE.cwd}/src/policies.ts`, 'export const network = {} as const;\n');
  const controller = cancellation();
  const r = rig({
    fix: (_request, state) => {
      state.findings = 1;
    },
  });
  const exec = gitExec(r.calls, { dirty: false }, (line) => {
    if (line === 'git add -A') controller.abort(STOP);
  });
  const ports: Ports = {
    ...w.ports,
    exec,
    git: {
      ...w.ports.git,
      headSha: async () =>
        headFails && controller.signal.aborted
          ? Promise.reject(new Error('git is gone'))
          : Promise.resolve('abc1234'),
    },
  };
  const ending = await polishRun(r, {
    ports,
    polish: { harness: r.harness },
    signal: controller.signal,
  });
  return { w, calls: r.calls, ending };
}

describe('upgrade abort in the polish loop: the built-in git', () => {
  it('[UAP-11] a git commit that lands and aborts is recorded through the new HEAD', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const tree = { dirty: false };
    const r = rig({
      fix: (_request, state) => {
        state.findings = 1;
        tree.dirty = true;
      },
    });
    const exec = gitExec(r.calls, tree, (line) => {
      if (!line.startsWith('git commit')) return;
      w.git.sha = 'def5678';
      controller.abort(STOP);
    });

    const ending = await polishRun(r, {
      ports: { ...w.ports, exec },
      polish: { harness: r.harness },
      signal: controller.signal,
    });

    expect(ending).toBe(STOP);
    expect(r.calls.filter((call) => call.startsWith('git commit'))).toHaveLength(1);
    expect(laterThan(r.calls, 'git commit')).toStrictEqual([]);
    expectAbortRecord(w, true);
  });

  it('[UAP-12] [regression] an abort in git add with an unchanged HEAD records no rewritten files', async () => {
    const { w, calls, ending } = await abortedAdd(false);

    expect(ending).toBe(STOP);
    expect(calls).toContain('git add -A');
    expect(laterThan(calls, 'git add -A')).toStrictEqual([]);
    expectAbortRecord(w, false);
  });

  it('[UAP-13] [regression] an abort in git add with an unreadable HEAD records rewritten files', async () => {
    const { w, calls, ending } = await abortedAdd(true);

    expect(ending).toBe(STOP);
    expect(laterThan(calls, 'git add -A')).toStrictEqual([]);
    expectAbortRecord(w, true);
  });
});

function launcherPorts(during: () => void = () => undefined): {
  readonly ports: Ports;
  readonly received: (AbortSignal | undefined)[];
} {
  const received: (AbortSignal | undefined)[] = [];
  const exec: SignalExec = {
    run: async (_command, _args, _cwd, options) => {
      received.push(options?.signal);
      during();
      return options?.signal?.aborted === true
        ? panic(options.signal.reason)
        : Promise.resolve({ code: 0, stdout: '', stderr: '' });
    },
  };
  return { ports: { ...fakeWorld().ports, exec }, received };
}

describe('launcher signal', () => {
  it('[UAP-14] a launcher gives the signal of the request to the process port', async () => {
    const { ports, received } = launcherPorts();
    const { signal } = cancellation();

    const request: SignalRequest = { batch: 'B', repo: '/work/repo', round: 1, signal };

    await launcherFor('codex', ports).fix(request);

    expect(received).toHaveLength(1);
    expect(received[0]).toBe(signal);
  });

  it('[UAP-15] a launcher reads the signal of the request once', async () => {
    const controllers: Cancellation[] = [];
    const { ports, received } = launcherPorts(() => {
      controllers[0]?.abort(STOP);
    });
    const request: SignalRequest = {
      batch: 'B',
      repo: '/work/repo',
      round: 1,
      get signal(): AbortSignal {
        const next = cancellation();
        controllers.push(next);
        return next.signal;
      },
    };

    const ending = await endingOf(async () => launcherFor('codex', ports).fix(request));

    expect(ending).toBe(STOP);
    expect(controllers).toHaveLength(1);
    expect(received[0]).toBe(controllers[0]?.signal);
  });

  it('[UAP-16] a signal getter of the request that throws rejects and starts no process', async () => {
    const { ports, received } = launcherPorts();
    const thrown = new Error('no signal here');
    const request: SignalRequest = {
      batch: 'B',
      repo: '/work/repo',
      round: 1,
      get signal(): AbortSignal {
        return panic(thrown);
      },
    };

    const ending = await endingOf(async () => launcherFor('codex', ports).fix(request));

    expect(ending).toBe(thrown);
    expect(received).toStrictEqual([]);
  });
});

describe('upgrade when the version probe of the harness ends early', () => {
  it('[UAP-4454-1] a probe that fails leaves a note and keeps the exit code of the check', async () => {
    const w = formatterWorld([], []);
    const r = rig({
      during: (name) => {
        if (name === 'version') panic(new Error('not logged in'));
      },
    });

    const ending = await polishRun(r, {
      ports: w.ports,
      polish: { harness: r.harness, git: r.git },
      signal: cancellation().signal,
    });

    const written = readJSON(w.files.get(RECORD) ?? '{}', isStored, 'upgrade.json');
    expect(ending).toStrictEqual({ resolved: ExitCode.FINDINGS });
    expect(r.calls).toStrictEqual(['check', 'head', 'version', 'check']);
    expect(written.exitCode).toBe(ExitCode.FINDINGS);
    expect(written.notes).toContain('Polish could not start codex: not logged in');
  });

  it('[UAP-4454-2] a probe that is aborted ends the run with the reason', async () => {
    const w = formatterWorld([], []);
    w.files.set(`${FAKE_BASE.cwd}/src/policies.ts`, 'export const network = {} as const;\n');
    const controller = cancellation();
    const r = rig({
      during: (name) => {
        if (name === 'version') controller.abort(STOP);
      },
    });

    const ending = await polishRun(r, {
      ports: w.ports,
      polish: { harness: r.harness, git: r.git },
      signal: controller.signal,
    });

    expect(ending).toBe(STOP);
    expect(r.calls).toStrictEqual(['check', 'head', 'version']);
    expectAbortRecord(w, false);
  });
});

const isPolishRecord = hasFields({
  exitCode: isNumber,
  stages: isStringList,
  notes: isStringList,
  polish: isOptional(isRecord),
});

const startNotes = (notes: readonly string[]): readonly string[] =>
  notes.filter((note) => note.startsWith('Polish could not start'));

describe('upgrade: the migration commit waits for the version probe', () => {
  it('[PHS-1] a harness that cannot report its version leaves the edit pending and uncommitted', async () => {
    const w = formatterWorld([], []);
    const r = rig({
      pending: [CHANGE],
      during: (name) => {
        if (name === 'version') panic(new Error('codex exited with code 126: not executable'));
      },
    });

    const ending = await polishRun(r, {
      ports: w.ports,
      polish: { harness: r.harness, git: r.git },
      signal: cancellation().signal,
    });

    expect(ending).toStrictEqual({ resolved: ExitCode.FINDINGS });
    expect(r.calls).toStrictEqual(['check', 'head', 'version', 'check']);
    expect(r.state.pending).toStrictEqual([CHANGE]);
    const written = readJSON(w.files.get(RECORD) ?? '{}', isPolishRecord, 'upgrade.json');
    expect(written.exitCode).toBe(ExitCode.FINDINGS);
    expect(written.stages.slice(-3)).toStrictEqual(['check', 'polish', 'report']);
    expect(written.polish).toBeUndefined();
    expect(startNotes(written.notes)).toStrictEqual([
      'Polish could not start codex: codex exited with code 126: not executable',
    ]);
  });

  it('[PHS-2] a harness that starts gets the migration commit before the first batch', async () => {
    const w = formatterWorld([], []);
    const r = rig({
      pending: [CHANGE],
      fix: (_request, state) => {
        state.findings = 0;
        state.pending = [CHANGE];
      },
    });
    const messages: string[] = [];
    const git: PolishGit = {
      ...r.git,
      commit: async (cwd, message) => {
        messages.push(message);
        const sha = await r.git.commit(cwd, message);
        return messages.length === 1 ? sha : 'fedcba9';
      },
    };

    const ending = await polishRun(r, {
      ports: w.ports,
      polish: { harness: r.harness, git },
      signal: cancellation().signal,
    });

    expect(ending).toStrictEqual({ resolved: ExitCode.OK });
    expect(r.calls).toStrictEqual([
      'check',
      'head',
      'version',
      'changes',
      'commit',
      'check',
      'fix',
      'changes',
      'check',
      'commit',
      'check',
    ]);
    expect(messages).toStrictEqual([
      'better-effect: deterministic migration',
      'polish round 1: 3 to 0 findings',
    ]);
    const written = readJSON(w.files.get(RECORD) ?? '{}', isPolishRecord, 'upgrade.json');
    expect(written.polish).toStrictEqual({
      harness: 'codex',
      harnessVersion: '1',
      promptFile: 'p.md',
      promptHash: 'h',
      gitBeforePolish: 'def5678',
      rounds: [{ round: 1, findingsBefore: 3, findingsAfter: 0, filesChanged: ['src/a.ts'] }],
      stoppedBecause: 'zero-findings',
      assertionsUnchanged: true,
    });
  });

  it('[PHS-3] an abort in the version probe keeps the edit pending and records the rewritten files', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const r = rig({
      pending: [CHANGE],
      during: (name) => {
        if (name === 'version') controller.abort(STOP);
      },
    });

    const ending = await polishRun(r, {
      ports: w.ports,
      polish: { harness: r.harness, git: r.git },
      signal: controller.signal,
      changed: ['src/a.ts'],
    });

    expect(ending).toBe(STOP);
    expect(r.calls).toStrictEqual(['check', 'head', 'version']);
    expect(r.state.pending).toStrictEqual([CHANGE]);
    expectAbortRecord(w, true);
  });

  for (const [id, call, message, calls] of [
    ['PHS-4', 'changes', 'git status failed', ['check', 'head', 'version', 'changes']],
    ['PHS-5', 'commit', 'git commit failed', ['check', 'head', 'version', 'changes', 'commit']],
  ] as const) {
    it(`[${id}] a failed ${call} call after the probe is a Git failure and not a failed start`, async () => {
      const w = formatterWorld([], []);
      const r = rig({
        pending: [CHANGE],
        during: (name) => {
          if (name === call) panic(new Error(message));
        },
      });

      const ending = await polishRun(r, {
        ports: w.ports,
        polish: { harness: r.harness, git: r.git },
        signal: cancellation().signal,
      });

      expect(ending).toStrictEqual({ resolved: ExitCode.INTERNAL });
      expect(r.calls).toStrictEqual(calls);
      const written = readJSON(w.files.get(RECORD) ?? '{}', isPolishRecord, 'upgrade.json');
      expect(written.notes).toContain(message);
      expect(startNotes(written.notes)).toStrictEqual([]);
    });
  }
});
