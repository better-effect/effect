import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { attempt } from '../airlocks/attempt.ts';
import { ExitCode } from '../exit-codes.ts';
import { execPolishGit } from '../polish.ts';
import type { FileChange, PolishGit, PolishHarness } from '../polish.ts';
import type { Exec, Fs, Git, Ports } from '../ports.ts';
import type { UpgradePolish, UpgradeStages } from '../upgrade.ts';
import { checkSignal, recordCommitPending, recordCommitted, writeRecord } from './run.ts';
import type { Run } from './run.ts';

export const UNPRINTABLE_REASON_NOTE = 'aborted: the reason has no text form';

type Call<Value> = () => Promise<Value>;

async function checkedBefore<Value>(signal: AbortSignal, call: Call<Value>): Promise<Value> {
  checkSignal(signal);
  return call();
}

async function checkedAround<Value>(signal: AbortSignal, call: Call<Value>): Promise<Value> {
  const value = await checkedBefore(signal, call);
  checkSignal(signal);
  return value;
}

function abortableExec(exec: Exec, signal: AbortSignal): Exec {
  return {
    run: async (command, args, cwd, options) => {
      const maxBuffer = options?.maxBuffer;
      const timeout = options?.timeout;
      const given: Parameters<Exec['run']>[3] = {
        ...(maxBuffer === undefined ? {} : { maxBuffer }),
        ...(timeout === undefined ? {} : { timeout }),
        signal,
      };
      return checkedAround(signal, async () => exec.run(command, args, cwd, given));
    },
  };
}

function abortableGit(git: Git, signal: AbortSignal): Git {
  return {
    isClean: async (cwd) => checkedAround(signal, async () => git.isClean(cwd, { signal })),
    headSha: async (cwd) => checkedAround(signal, async () => git.headSha(cwd, { signal })),
  };
}

function abortableFs(fs: Fs, signal: AbortSignal): Fs {
  const { realpath, entryExists, createText, createTextLike, link, createDir } = fs;
  return {
    readText: async (path) => checkedAround(signal, async () => fs.readText(path)),
    exists: async (path) => checkedAround(signal, async () => fs.exists(path)),
    list: async (dir) => checkedAround(signal, async () => fs.list(dir)),
    realpath:
      realpath === undefined
        ? undefined
        : async (path) => checkedAround(signal, async () => realpath.call(fs, path)),
    entryExists:
      entryExists === undefined
        ? undefined
        : async (path) => checkedAround(signal, async () => entryExists.call(fs, path)),
    writeText: async (path, content) =>
      checkedBefore(signal, async () => fs.writeText(path, content)),
    rename: async (from, to) => checkedBefore(signal, async () => fs.rename(from, to)),
    remove: async (path) => fs.remove(path),
    createText:
      createText === undefined
        ? undefined
        : async (path, content) =>
            checkedBefore(signal, async () => createText.call(fs, path, content)),
    createTextLike:
      createTextLike === undefined
        ? undefined
        : async (path, content, model) =>
            checkedBefore(signal, async () => createTextLike.call(fs, path, content, model)),
    link:
      link === undefined
        ? undefined
        : async (target, path) => checkedBefore(signal, async () => link.call(fs, target, path)),
    createDir:
      createDir === undefined
        ? undefined
        : async (path) => checkedBefore(signal, async () => createDir.call(fs, path)),
  };
}

export function abortablePorts(ports: Ports, signal: AbortSignal): Ports {
  return {
    exec: abortableExec(ports.exec, signal),
    fs: abortableFs(ports.fs, signal),
    git: abortableGit(ports.git, signal),
    env: ports.env,
  };
}

export function abortableStages(stages: UpgradeStages, signal: AbortSignal): UpgradeStages {
  const checked =
    <Args extends unknown[], Value>(stage: (...args: Args) => Value) =>
    (...args: Args): Value => {
      checkSignal(signal);
      return stage.call(stages, ...args);
    };
  return {
    preflight: checked(stages.preflight),
    init: checked(stages.init),
    appLayout: checked(stages.appLayout),
    codemod: checked(stages.codemod),
    compose: checked(stages.compose),
    generate: checked(stages.generate),
    planDependencies: checked(stages.planDependencies),
    applyDependencies: checked(stages.applyDependencies),
    repair: checked(stages.repair),
    check: checked(stages.check),
    polish: checked(stages.polish),
    harness: checked(stages.harness),
    buildReport: checked(stages.buildReport),
    writeReport: checked(stages.writeReport),
  };
}

export function abortableRun(run: Run, signal: AbortSignal): Run {
  return {
    ...run,
    ports: abortablePorts(run.ports, signal),
    stages: abortableStages(run.stages, signal),
    signal,
  };
}

function abortableHarness(harness: PolishHarness, signal: AbortSignal): PolishHarness {
  return {
    name: harness.name,
    promptFile: harness.promptFile,
    promptHash: harness.promptHash,
    version: async () => checkedAround(signal, async () => harness.version()),
    fix: async (request) => checkedBefore(signal, async () => harness.fix({ ...request, signal })),
  };
}

function abortablePolishGit(git: PolishGit, signal: AbortSignal): PolishGit {
  return {
    head: async (cwd) => checkedAround(signal, async () => git.head(cwd)),
    changes: async (cwd) => checkedAround(signal, async () => git.changes(cwd)),
    commit: async (cwd, message) => checkedAround(signal, async () => git.commit(cwd, message)),
    discard: async (cwd) => checkedAround(signal, async () => git.discard(cwd)),
  };
}

export function recordingGit(run: Run, git: PolishGit): PolishGit {
  let latest: readonly FileChange[] = [];
  return {
    head: async (cwd) => git.head(cwd),
    changes: async (cwd) => {
      const found = await git.changes(cwd);
      latest = found;
      return found;
    },
    commit: async (cwd, message) => {
      const files = latest.map((change) => change.file);
      recordCommitPending(run);
      const sha = await git.commit(cwd, message);
      recordCommitted(run, files);
      return sha;
    },
    discard: async (cwd) => git.discard(cwd),
  };
}

export interface PolishPorts {
  readonly harness: PolishHarness;
  readonly git: PolishGit;
}

export function abortablePolish(run: Run, polish: UpgradePolish): PolishPorts {
  const { signal } = run;
  const { harness } = polish;
  const git = polish.git ?? execPolishGit(run.ports);
  if (signal === undefined) return { harness, git };
  return {
    harness: abortableHarness(harness, signal),
    git: recordingGit(run, abortablePolishGit(git, signal)),
  };
}

const commitLanded = (run: Run): Op<boolean> =>
  op('commitLanded')(async (ctx): Promise<boolean> => {
    if (run.commit === 'none') return false;
    if (run.startSha === '') return true;
    const { git } = run.cleanup;
    const head = await attempt(async () => git.headSha(run.cwd, { signal: ctx.signal }));
    return head.kind !== 'ok' || head.value !== run.startSha;
  });

const confirmedClean = (run: Run): Op<boolean> =>
  op('confirmedClean')(async (ctx): Promise<boolean> => {
    const { exec, git } = run.cleanup;
    const clean = await attempt(async () => git.isClean(run.cwd, { signal: ctx.signal }));
    if (clean.kind !== 'ok' || !clean.value) return false;
    const status = await attempt(async () =>
      exec.run('git', ['status', '--porcelain'], run.cwd, { signal: ctx.signal }),
    );
    return status.kind === 'ok' && status.value.code === 0 && status.value.stdout === '';
  });

const rewroteFiles = (run: Run): Op<boolean> =>
  op('rewroteFiles')(async (ctx): Promise<boolean> => {
    if (run.changed.size > 0 || run.committed.size > 0) return true;
    if (await ctx.use(commitLanded(run))) return true;
    return run.ran.includes('codemod') && !(await ctx.use(confirmedClean(run)));
  });

export const recordAbort = (run: Run, reason: unknown): Op<void> =>
  op('recordAbort')(async (ctx): Promise<void> => {
    const note = await attempt(() => `aborted: ${errorMessage(reason)}`);
    run.notes.push(note.kind === 'ok' ? note.value : UNPRINTABLE_REASON_NOTE);
    const filesRewritten = await ctx.use(rewroteFiles(run));
    await ctx.use(writeRecord({ ...run, ports: run.cleanup }, ExitCode.INTERNAL, filesRewritten));
  });
