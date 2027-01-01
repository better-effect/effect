import { tmpdir } from 'node:os';
import { causeOf, op, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import type { Cancellation } from '@better-effect/kernel/internal';
import { describe, expect, it } from '@rstest/core';
import { ATOMIC_TEMP_SUFFIX } from '../src/atomic-write.ts';
import { checkAirlocks } from '../src/check/airlocks.ts';
import { ExitCode } from '../src/exit-codes.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { DEFAULT_STAGES, upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import { OXLINT_FILE } from './support/lint-config.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { harnessResult } from './support/harness-result.ts';
import { hasFields, isBoolean, isNumber, isStringList, readJson } from './support/json-read.ts';
import { valueOfOp } from './support/op-value.ts';
import type { SignalExec, SignalExecOptions, SignalGit } from './support/signal-ports.ts';
import {
  FAKE_BASE,
  INSTALLED,
  RECORD,
  formatterCalls,
  formatterWorld,
  withFindings,
} from './support/upgrade-format.ts';

const { cwd: CWD } = FAKE_BASE;
const REPORT = `${CWD}/be-migration/report.json`;
const PROBE = `${CWD}/airlocks/example.be-probe.ts`;
const STOP = new Error('stop now');
const STOP_NOTE = 'aborted: stop now';
const RESTORE_NOTE =
  'Source files were rewritten and kept. To return to the original tree run `git restore .` and `git clean -fd` (or `git checkout .`).';
const THROUGH_REPAIR = [
  'preflight',
  'init',
  'codemod',
  'compose',
  'generate',
  'deps',
  'lintConfig',
  'repair',
];

type StageName =
  | 'preflight'
  | 'init'
  | 'codemod'
  | 'compose'
  | 'generate'
  | 'deps'
  | 'lintConfig'
  | 'repair'
  | 'check'
  | 'harness'
  | 'report';

type Hooks = Partial<Readonly<Record<StageName, (ports: Ports) => void>>>;
type Repaired = Awaited<ReturnType<UpgradeStages['repair']>>;

interface StageResults {
  readonly changed?: readonly string[];
  readonly repaired?: Partial<Repaired>;
}

interface Fakes {
  readonly log: StageName[];
  readonly stages: Partial<UpgradeStages>;
}

function fakes(hooks: Hooks = {}, results: StageResults = {}): Fakes {
  const log: StageName[] = [];
  const step = (name: StageName, ports: Ports): void => {
    log.push(name);
    hooks[name]?.(ports);
  };
  const repaired: Repaired = {
    rounds: 0,
    changedFiles: [],
    remaining: [],
    unknownFailureSites: [],
    exitCode: 0,
    ...results.repaired,
  };
  const stages: Partial<UpgradeStages> = {
    preflight: async (...args) => {
      step('preflight', args[1]);
      return DEFAULT_STAGES.preflight(...args);
    },
    init: async (_cwd, ports) => {
      step('init', ports);
      return Promise.resolve({ detections: [], airlocks: [], changedFiles: [], lines: [] });
    },
    codemod: async (_options, ports) => {
      step('codemod', ports);
      return Promise.resolve({
        passes: 1,
        changedFiles: results.changed ?? ['src/index.ts'],
        residual: [],
        maxPassesReached: false,
        errors: [],
      });
    },
    compose: async (_project, ports) => {
      step('compose', ports);
      return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
    },
    generate: async (_project, _files, ports) => {
      step('generate', ports);
      return Promise.resolve([]);
    },
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: async (_project, _plan, ports) => {
      step('deps', ports);
      return Promise.resolve(INSTALLED);
    },
    lintConfig: async (_input, ports) => {
      step('lintConfig', ports);
      return Promise.resolve({ outcomes: [], changedFiles: [], notes: [] });
    },
    repair: async (_project, ports) => {
      step('repair', ports);
      return Promise.resolve(repaired);
    },
    check: async (_project, _options, ports) => {
      step('check', ports);
      return Promise.resolve(withFindings(0));
    },
    harness: async (_before, _after, _options, ports) => {
      step('harness', ports);
      return Promise.resolve(harnessResult(0));
    },
    writeReport: async (...args) => {
      step('report', args[2]);
      return DEFAULT_STAGES.writeReport(...args);
    },
  };
  return { log, stages };
}

interface Started {
  readonly line: string;
  readonly options: SignalExecOptions | undefined;
}

function spied(
  w: FakeWorld,
  during: (line: string) => void = () => undefined,
): { readonly ports: Ports; readonly started: Started[] } {
  const started: Started[] = [];
  const exec: SignalExec = {
    run: async (command, args, cwd, options) => {
      const line = [command, ...args].join(' ');
      started.push({ line, options });
      const result = await w.ports.exec.run(command, args, cwd);
      during(line);
      return result;
    },
  };
  return { ports: { ...w.ports, exec }, started };
}

const withFs = (ports: Ports, fs: Partial<Fs>): Ports => ({ ...ports, fs: { ...ports.fs, ...fs } });

const isRemoval = (line: string): boolean => line.startsWith('git worktree remove');

const abortedRemovals = (started: readonly Started[]): readonly boolean[] =>
  started
    .filter(({ line }) => isRemoval(line))
    .map(({ options }) => options?.signal?.aborted ?? false);

async function endingOf(target: Op<unknown>): Promise<unknown> {
  const result = await run(target);
  return result.kind === 'ok' ? { resolved: result.value } : causeOf(result);
}

async function upgradeWith(
  ports: Ports,
  f: Fakes,
  signal: AbortSignal,
  options: Partial<UpgradeOptions> = {},
): Promise<unknown> {
  return endingOf(upgrade({ ...FAKE_BASE, ...options, stages: f.stages }, ports, { signal }));
}

const isStored = hasFields({
  exitCode: isNumber,
  filesRewritten: isBoolean,
  stages: isStringList,
  notes: isStringList,
});

const stored = (w: FakeWorld) => readJson(w.files.get(RECORD) ?? '{}', isStored, 'upgrade.json');

function expectAbortRecord(w: FakeWorld): void {
  const written = stored(w);
  expect(written.exitCode).toBe(ExitCode.INTERNAL);
  expect(written.notes).toContain(STOP_NOTE);
}

function signalWithReason(controller: Cancellation, reason: () => unknown): AbortSignal {
  Object.defineProperty(controller.signal, 'reason', { get: reason });
  return controller.signal;
}

describe('upgrade abort: entry and record', () => {
  it('[UPAB-1] a signal that is already aborted rejects with its reason and does no work', async () => {
    const w = formatterWorld([], []);
    const f = fakes();

    const ending = await upgradeWith(w.ports, f, AbortSignal.abort(STOP));

    expect(ending).toBe(STOP);
    expect(f.log).toStrictEqual([]);
    expect(w.execCalls).toStrictEqual([]);
    expect(w.writes).toStrictEqual([]);
  });

  it('[UPAB-2] an abort in a stage starts nothing more and records the rewritten files', async () => {
    const w = formatterWorld([], ['oxfmt']);
    const controller = cancellation();
    const f = fakes({
      repair: () => {
        w.git.clean = false;
        controller.abort(STOP);
      },
    });

    const ending = await upgradeWith(w.ports, f, controller.signal);

    expect(ending).toBe(STOP);
    expect(f.log).toStrictEqual(THROUGH_REPAIR);
    expect(formatterCalls(w)).toStrictEqual([]);
    expectAbortRecord(w);
    const written = stored(w);
    expect(written.filesRewritten).toBe(true);
    expect(written.stages).toStrictEqual(THROUGH_REPAIR);
    expect(written.notes).toContain(RESTORE_NOTE);
  });

  it('[UPAB-2066-1] an abort in the lintConfig stage starts no repair and writes the abort record', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const f = fakes({
      lintConfig: () => {
        controller.abort(STOP);
      },
    });

    const ending = await upgradeWith(w.ports, f, controller.signal);

    const throughLintConfig = THROUGH_REPAIR.slice(0, -1);
    expect(ending).toBe(STOP);
    expect(f.log).toStrictEqual(throughLintConfig);
    expect(stored(w).stages).toStrictEqual(throughLintConfig);
    expectAbortRecord(w);
  });

  it('[UPAB-2066-2] an abort after the real lint stage creates its temp file starts no repair', async () => {
    const w = formatterWorld([], []);
    const original = '{ "extends": [] }\n';
    w.files.set(
      `${CWD}/package.json`,
      JSON.stringify({
        name: 'app',
        dependencies: { '@better-effect/lint': '1.0.0' },
        devDependencies: { eslint: '1.0.0', oxlint: '1.0.0', 'typescript-eslint': '1.0.0' },
      }),
    );
    w.files.set(`${CWD}/${OXLINT_FILE}`, original);
    const controller = cancellation();
    const realWrite = w.ports.fs.writeText;
    let lintTempWritten = false;
    const targetRenames: string[] = [];
    const ports = withFs(w.ports, {
      writeText: async (path, content) => {
        await realWrite(path, content);
        if (path.includes(OXLINT_FILE) && path.includes(ATOMIC_TEMP_SUFFIX)) {
          lintTempWritten = true;
          controller.abort(STOP);
        }
      },
      rename: async (from, to) => {
        if (to.endsWith(OXLINT_FILE)) targetRenames.push(to);
        await w.ports.fs.rename(from, to);
      },
    });
    const f = fakes();
    const stages: Partial<UpgradeStages> = {
      ...f.stages,
      lintConfig: async (input, stagePorts) => {
        f.log.push('lintConfig');
        return DEFAULT_STAGES.lintConfig(input, stagePorts);
      },
    };

    const ending = await upgradeWith(ports, { log: f.log, stages }, controller.signal);

    expect(ending).toBe(STOP);
    expect(lintTempWritten).toBe(true);
    expect(f.log).toContain('lintConfig');
    expect(f.log).not.toContain('repair');
    expect(targetRenames).toStrictEqual([]);
    expect(w.files.get(`${CWD}/${OXLINT_FILE}`)).toBe(original);
    expectAbortRecord(w);
    expect(
      [...w.files.keys()].some(
        (path) => path.includes(OXLINT_FILE) && path.includes(ATOMIC_TEMP_SUFFIX),
      ),
    ).toBe(false);
  });

  it('[UPAB-3] a reason that is a string is the rejection value and stands in the note', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const f = fakes({
      repair: () => {
        controller.abort('closed by the user');
      },
    });

    const ending = await upgradeWith(w.ports, f, controller.signal);

    expect(ending).toBe('closed by the user');
    expect(stored(w).notes).toContain('aborted: closed by the user');
  });

  it('[UPAB-4] a reason that has no text form is the rejection value and gets a fallback note', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const reason: unknown = Object.create(null);
    const f = fakes({
      repair: () => {
        controller.abort(reason);
      },
    });

    const ending = await upgradeWith(w.ports, f, controller.signal);

    expect(ending).toBe(reason);
    const written = stored(w);
    expect(written.exitCode).toBe(ExitCode.INTERNAL);
    expect(written.notes.filter((note) => /^aborted: \S/.test(note))).toHaveLength(1);
  });

  it('[UPAB-5] a clean check that rejects after the abort counts as rewritten files', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const ports: Ports = {
      ...w.ports,
      git: {
        ...w.ports.git,
        isClean: async () =>
          controller.signal.aborted
            ? Promise.reject(new Error('git is gone'))
            : Promise.resolve(true),
      },
    };
    const f = fakes(
      {
        codemod: () => {
          controller.abort(STOP);
        },
      },
      { changed: [] },
    );

    const ending = await upgradeWith(ports, f, controller.signal);

    expect(ending).toBe(STOP);
    expectAbortRecord(w);
    expect(stored(w).filesRewritten).toBe(true);
  });

  it('[UPAB-6] a record that cannot be written does not replace the reason', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const ports = withFs(w.ports, {
      rename: async (from, to) =>
        to === RECORD ? Promise.reject(new Error('disk full')) : w.ports.fs.rename(from, to),
    });
    const f = fakes({
      repair: () => {
        controller.abort(STOP);
      },
    });

    const ending = await upgradeWith(ports, f, controller.signal);

    expect(ending).toBe(STOP);
    expect(w.files.has(RECORD)).toBe(false);
  });

  it('[UPAB-7] an abort while the files of a failed run are formatted wins over the failure', async () => {
    const w = formatterWorld([], ['oxfmt']);
    const controller = cancellation();
    const { ports } = spied(w, (line) => {
      if (line.includes('/.bin/oxfmt')) controller.abort(STOP);
    });
    const f = fakes({ repair: () => panic(new Error('boom in repair')) });

    const ending = await upgradeWith(ports, f, controller.signal);

    expect(ending).toBe(STOP);
    expect(formatterCalls(w)).toHaveLength(1);
    expectAbortRecord(w);
  });

  it('[UPAB-8] an abort while a failed run is recorded wins over the failure', async () => {
    const w = formatterWorld([], ['oxfmt']);
    const controller = cancellation();
    const ports = withFs(w.ports, {
      rename: async (from, to) => {
        await w.ports.fs.rename(from, to);
        if (to === RECORD) controller.abort(STOP);
      },
    });
    const f = fakes({ repair: () => panic(new Error('boom in repair')) });

    const ending = await upgradeWith(ports, f, controller.signal);

    expect(ending).toBe(STOP);
    expect(formatterCalls(w)).toHaveLength(1);
    expectAbortRecord(w);
  });
});

describe('upgrade abort: nothing starts after the abort', () => {
  it('[UPAB-9] an abort while the project loads starts no preflight', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const ports = withFs(w.ports, {
      readText: async (path) => {
        const text = await w.ports.fs.readText(path);
        if (path === `${CWD}/package.json`) controller.abort(STOP);
        return text;
      },
    });
    const f = fakes();

    const ending = await upgradeWith(ports, f, controller.signal);

    expect(ending).toBe(STOP);
    expect(f.log).toStrictEqual([]);
  });

  it('[UPAB-10] an abort in a repair that asks for generated files starts no second generate', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const f = fakes(
      {
        repair: () => {
          controller.abort(STOP);
        },
      },
      {
        repaired: {
          changedFiles: ['src/a.ts'],
          unknownFailureSites: [{ file: 'src/a.ts', line: 1 }],
        },
      },
    );

    const ending = await upgradeWith(w.ports, f, controller.signal);

    expect(ending).toBe(STOP);
    expect(f.log.filter((name) => name === 'generate')).toHaveLength(1);
    expect(stored(w).stages.at(-1)).toBe('repair');
  });

  it('[UPAB-11] a git read in flight has the signal, and an abort in it starts no later stage', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const received: (AbortSignal | undefined)[] = [];
    const git: SignalGit = {
      ...w.ports.git,
      isClean: async (_cwd, options) => {
        received.push(options?.signal);
        controller.abort(STOP);
        return Promise.resolve(true);
      },
    };
    const ports: Ports = { ...w.ports, git };
    const f = fakes();

    const ending = await upgradeWith(ports, f, controller.signal);

    expect(ending).toBe(STOP);
    expect(received[0]).toBe(controller.signal);
    expect(f.log).toStrictEqual(['preflight']);
  });

  it('[UPAB-12] an abort in the before and after harness is no exit code and removes the worktree', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const { ports, started } = spied(w);
    const f = fakes({
      harness: () => {
        controller.abort(STOP);
        return panic(new Error('the harness stopped'));
      },
    });

    const ending = await upgradeWith(ports, f, controller.signal, { bench: true });

    expect(ending).toBe(STOP);
    expect(f.log.at(-1)).toBe('harness');
    expect(w.files.has(REPORT)).toBe(false);
    expect(abortedRemovals(started)).toStrictEqual([false]);
  });

  it('[UPAB-13] an abort in the install of the before worktree removes it and starts no stage', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const { ports, started } = spied(w, (line) => {
      if (line === 'pnpm install --frozen-lockfile') controller.abort(STOP);
    });
    const f = fakes();

    const ending = await upgradeWith(ports, f, controller.signal, { bench: true });

    expect(ending).toBe(STOP);
    expect(f.log).toStrictEqual(['preflight', 'init']);
    expect(abortedRemovals(started)).toStrictEqual([false]);
  });
});

async function finishedRun(signal: AbortSignal | undefined) {
  const w = formatterWorld([], ['oxfmt']);
  const f = fakes();
  const { ports, started } = spied(w);
  const options = { ...FAKE_BASE, bench: true, stages: f.stages };
  const ending = await endingOf(
    signal === undefined ? upgrade(options, ports) : upgrade(options, ports, { signal }),
  );
  const lines = started.map(({ line }) =>
    line.replaceAll(/be-before-[0-9a-f-]{36}/g, 'be-before-<id>'),
  );
  return { ending, log: f.log, stages: stored(w).stages, lines };
}

describe('upgrade abort: a signal that stays live', () => {
  it('[UPAB-14] [regression] a signal that never aborts changes no exit code, stage or process call', async () => {
    const plain = await finishedRun(undefined);
    const live = await finishedRun(cancellation().signal);

    expect(plain.ending).toStrictEqual({ resolved: ExitCode.OK });
    expect(plain.lines.length).toBeGreaterThan(0);
    expect(live).toStrictEqual(plain);
  });
});

describe('upgrade abort: the final boundary', () => {
  it('[UPAB-15] an abort in the worktree removal of a good run rejects and replaces the record', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const codes: number[] = [];
    const { ports, started } = spied(w, (line) => {
      if (!isRemoval(line)) return;
      codes.push(stored(w).exitCode);
      controller.abort(STOP);
    });

    const ending = await upgradeWith(ports, fakes(), controller.signal, { bench: true });

    expect(ending).toBe(STOP);
    expect(codes).toStrictEqual([ExitCode.OK]);
    expect(started.filter(({ line }) => isRemoval(line))).toHaveLength(1);
    expectAbortRecord(w);
  });

  it('[UPAB-16] an abort inside the failure handling removes the worktree once and gives the reason', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const { ports, started } = spied(w);
    const hostile = {
      [Symbol.toPrimitive]: (): never => {
        controller.abort(STOP);
        return panic(new Error('no text form'));
      },
    };
    const f = fakes({ repair: () => panic(hostile) });

    const ending = await upgradeWith(ports, f, controller.signal, { bench: true });

    expect(ending).toBe(STOP);
    expect(abortedRemovals(started)).toStrictEqual([false]);
    expectAbortRecord(w);
  });
});

describe('upgrade abort: the file system port', () => {
  it('[UPAB-17] an abort in the first realpath call starts no second one before the record', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const asked: string[] = [];
    const ports = withFs(w.ports, {
      realpath: async (path) => {
        asked.push(path);
        controller.abort(STOP);
        return Promise.resolve(path);
      },
    });

    const ending = await upgradeWith(ports, fakes(), controller.signal);

    expect(ending).toBe(STOP);
    expect(asked).toStrictEqual([CWD, CWD, tmpdir()]);
    expectAbortRecord(w);
  });

  it('[UPAB-18] [regression] a port without realpath gives the stages none and the run ends well', async () => {
    const w = formatterWorld([], []);
    const seen: Ports[] = [];
    const f = fakes({
      check: (ports) => {
        seen.push(ports);
      },
    });

    const ending = await upgradeWith(w.ports, f, cancellation().signal);

    expect(ending).toStrictEqual({ resolved: ExitCode.OK });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.fs.realpath).toBeUndefined();
    expect(seen[0]?.fs.createText).toBeUndefined();
  });
});

interface TempFiles {
  readonly ports: Ports;
  readonly created: string[];
  readonly renamed: string[];
  readonly removed: string[];
}

function tempFiles(w: FakeWorld, create: Exclude<Fs['createText'], undefined>): TempFiles {
  const created: string[] = [];
  const renamed: string[] = [];
  const removed: string[] = [];
  const ports = withFs(w.ports, {
    createText: async (path, content) => {
      created.push(path);
      return create(path, content);
    },
    rename: async (from, to) => {
      renamed.push(to);
      return w.ports.fs.rename(from, to);
    },
    remove: async (path) => {
      removed.push(path);
      return w.ports.fs.remove(path);
    },
  });
  return { ports, created, renamed, removed };
}

const tempOf = (created: readonly string[], target: string): string | undefined =>
  created.find((path) => path.startsWith(`${target}${ATOMIC_TEMP_SUFFIX}`));

function abortInCreate(w: FakeWorld, target: string, controller: Cancellation): TempFiles {
  return tempFiles(w, async (path, content) => {
    await w.ports.fs.writeText(path, content);
    if (path.startsWith(target)) controller.abort(STOP);
  });
}

describe('upgrade abort: the temporary file of a write', () => {
  it('[UPAB-19] an abort in the create of the report removes the temporary file and keeps the old report', async () => {
    const w = formatterWorld([], []);
    w.files.set(REPORT, 'old report\n');
    const controller = cancellation();
    const t = abortInCreate(w, REPORT, controller);

    const ending = await upgradeWith(t.ports, fakes(), controller.signal);
    const leftovers = [...w.files.keys()].filter((path) => path.includes(ATOMIC_TEMP_SUFFIX));

    expect(ending).toBe(STOP);
    expect(t.renamed.filter((path) => path !== RECORD)).toStrictEqual([]);
    expect(t.removed).toStrictEqual([tempOf(t.created, REPORT)]);
    expect(leftovers).toStrictEqual([]);
    expect(w.files.get(REPORT)).toBe('old report\n');
  });

  it('[UPAB-20] an abort in the create of the record removes the temporary file and writes the abort record', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const t = abortInCreate(w, RECORD, controller);

    const ending = await upgradeWith(t.ports, fakes(), controller.signal);

    expect(ending).toBe(STOP);
    expect(t.removed).toStrictEqual([tempOf(t.created, RECORD)]);
    expect(t.renamed.filter((path) => path === RECORD)).toHaveLength(1);
    expectAbortRecord(w);
  });

  it('[UPAB-21] [regression] a temporary name that is taken leaves the other file alone', async () => {
    const w = formatterWorld([], []);
    const t = tempFiles(w, async (path, content) => {
      if (!path.startsWith(REPORT)) return w.ports.fs.writeText(path, content);
      w.files.set(path, 'not ours');
      return Promise.reject(new Error('EEXIST: file already exists'));
    });

    const ending = await upgradeWith(t.ports, fakes(), cancellation().signal);

    expect(ending).toStrictEqual({ resolved: ExitCode.INTERNAL });
    expect(t.removed).toStrictEqual([]);
    expect(w.files.get(tempOf(t.created, REPORT) ?? '')).toBe('not ours');
  });
});

describe('upgrade abort: hostile signals', () => {
  it('[UPAB-22] the signal of the context is read once', async () => {
    const w = formatterWorld([], []);
    const f = fakes();
    const live = cancellation().signal;
    const later = AbortSignal.abort(STOP);
    let reads = 0;
    const context = {
      get signal(): AbortSignal {
        reads += 1;
        return reads === 1 ? live : later;
      },
    };

    const ending = await endingOf(upgrade({ ...FAKE_BASE, stages: f.stages }, w.ports, context));

    expect(ending).toStrictEqual({ resolved: ExitCode.OK });
    expect(reads).toBe(1);
  });

  it('[UPAB-23] a signal getter that throws rejects with its value and does no work', async () => {
    const w = formatterWorld([], []);
    const f = fakes();
    const thrown = new Error('no signal here');
    const context = {
      get signal(): AbortSignal {
        return panic(thrown);
      },
    };

    const ending = await endingOf(upgrade({ ...FAKE_BASE, stages: f.stages }, w.ports, context));

    expect(ending).toBe(thrown);
    expect(f.log).toStrictEqual([]);
    expect(w.execCalls).toStrictEqual([]);
    expect(w.writes).toStrictEqual([]);
  });

  it('[UPAB-24] a reason getter that throws on an aborted signal rejects with its value', async () => {
    const w = formatterWorld([], []);
    const f = fakes();
    const thrown = new Error('no reason here');
    const controller = cancellation();
    controller.abort(STOP);
    const signal = signalWithReason(controller, () => panic(thrown));

    const ending = await upgradeWith(w.ports, f, signal);

    expect(ending).toBe(thrown);
    expect(f.log).toStrictEqual([]);
    expect(w.execCalls).toStrictEqual([]);
    expect(w.writes).toStrictEqual([]);
  });

  it('[UPAB-25] [regression] the reason of a live signal is never read', async () => {
    const w = formatterWorld([], []);
    let reads = 0;
    const signal = signalWithReason(cancellation(), () => {
      reads += 1;
      return panic(new Error('no reason here'));
    });

    const ending = await upgradeWith(w.ports, fakes(), signal);

    expect(ending).toStrictEqual({ resolved: ExitCode.OK });
    expect(reads).toBe(0);
  });
});

describe('upgrade abort: a parent op and the check probe', () => {
  it('[UPAB-26] an abort of the parent run still removes the worktree and writes the record', async () => {
    const w = formatterWorld([], []);
    const controller = cancellation();
    const { ports, started } = spied(w);
    const f = fakes({
      repair: () => {
        controller.abort(STOP);
      },
    });
    const parent = op('parent')(async (ctx): Promise<ExitCode> =>
      ctx.use(
        upgrade({ ...FAKE_BASE, bench: true, stages: f.stages }, ports, { signal: ctx.signal }),
      ),
    );

    const ended = await run(parent, {}, { signal: controller.signal });

    expect(ended.kind).toBe('aborted');
    expect(ended.kind === 'ok' ? undefined : causeOf(ended)).toBe(STOP);
    expect(abortedRemovals(started)).toStrictEqual([false]);
    expectAbortRecord(w);
  });

  it('[UPAB-27] an abort in the write of an airlock probe removes the probe and starts no compiler', async () => {
    const w = formatterWorld([], []);
    w.files.set(
      `${CWD}/airlocks/example.ts`,
      "export type ExampleError = 'broken';\nexport const classify = (): ExampleError => 'broken';\n",
    );
    const controller = cancellation();
    const removed: string[] = [];
    const ports = withFs(w.ports, {
      writeText: async (path, content) => {
        await w.ports.fs.writeText(path, content);
        if (path === PROBE) controller.abort(STOP);
      },
      remove: async (path) => {
        removed.push(path);
        return w.ports.fs.remove(path);
      },
    });
    const f = fakes();
    const stages: Partial<UpgradeStages> = {
      ...f.stages,
      check: async (project, _options, given) => {
        await valueOfOp(checkAirlocks(project, given));
        return withFindings(0);
      },
    };

    const ending = await upgradeWith(ports, { log: f.log, stages }, controller.signal);

    expect(ending).toBe(STOP);
    expect(w.writes).toContain(PROBE);
    expect(removed).toContain(PROBE);
    expect(w.files.has(PROBE)).toBe(false);
    expect(w.execCalls.filter(({ args }) => args.includes('--noEmit'))).toStrictEqual([]);
    expect(f.log).not.toContain('report');
  });
});
