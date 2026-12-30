import path from 'node:path';
import { op } from '@better-effect/kernel';
import { withOwnLogin } from '@better-effect/tools-pick';
import type { Op } from '@better-effect/kernel';
import {
  cleanupRun,
  earlierRuleOf,
  instanceHomeOf,
  mergedPartOf,
  runRootsOf,
  sinkFactoryOf,
} from '@better-effect/zf-director';
import type { StartPruneInput } from '@better-effect/zf-director';
import {
  gitExtrasOf,
  homeOf,
  instanceIDOf,
  runFolderOf,
  serialLock,
  tried,
} from '@better-effect/zf-model';
import type { DirectorConfig, Flags, StateError, UsageError } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import { makeLog, runFilesOf } from '@better-effect/zf-state';
import {
  LEGACY_SCRATCH_FOLDER,
  SCRATCH_SUBFOLDER,
  runStandingOf,
  scratchRootOf,
  worktreesRootOf,
} from '@better-effect/zf-worktrees';
import type { TidyNote } from '@better-effect/zf-worktrees';
import { DONE } from './cli-types.ts';
import type { ContributeDeps, ContributeEnd } from './cli-types.ts';

const FAILED: ContributeEnd = Object.freeze({ kind: 'done', code: 1 });

function verbOf(outcome: TidyNote['outcome'], apply: boolean): string {
  if (outcome !== 'removed') return outcome;
  return apply ? 'removed' : 'would remove';
}

export function cleanupLine(note: TidyNote, apply: boolean): string {
  return `${verbOf(note.outcome, apply)}\t${note.path}\t${note.why}`;
}

function logOf(flags: Flags, deps: ContributeDeps): Log & { flush: () => Op<void> } {
  const quiet = (): void => undefined;
  if (flags.apply) {
    return makeLog({
      append: deps.files.appendEvent,
      clock: { now: deps.now, sleep: async () => Promise.resolve() },
      out: deps.prompter.say,
      err: deps.prompter.say,
    });
  }
  return {
    say: deps.prompter.say,
    line: quiet,
    warn: deps.prompter.say,
    event: quiet,
    flush: () => op('cleanup-flush')(async () => Promise.resolve(undefined)),
  };
}

export function cleanupMode(
  flags: Flags,
  deps: ContributeDeps,
  read: Op<DirectorConfig, UsageError | StateError>,
): Op<ContributeEnd, StateError> {
  return op<{ errors: StateError }>('cleanup-mode')(async (ctx) => {
    const say = deps.prompter.say;
    const config = await ctx.use(tried(read));
    const clone = await ctx.use(tried(deps.mainCloneOf(deps.cwd)));
    const state = await ctx.use(deps.files.state.read());
    if (!config.ok || !clone.ok || state === undefined) {
      say(
        'contribute: cleanup needs the config file, a clone of the repository and a state file of this home.',
      );
      return FAILED;
    }
    if (flags.apply && (await ctx.use(deps.files.state.holder())) !== undefined) {
      say(
        'contribute: a director runs with this home: its own cleanup pass does the work. Stop it before --apply.',
      );
      return FAILED;
    }
    const mainClone = clone.value;
    const settings = config.value;
    const git = deps.git(mainClone, state.repository, gitExtrasOf(settings, undefined));
    const common = await ctx.use(tried(git.commonDir(mainClone)));
    const commonDir = common.ok ? common.value : path.join(mainClone, '.git');
    const files = runFilesOf(deps.files.runs);
    const log = logOf(flags, deps);
    const merged = mergedPartOf(settings, () =>
      deps.tracker(state.repository, withOwnLogin(settings, state.login).trustedLogins),
    );
    const base: StartPruneInput = {
      ...merged,
      git,
      lock: serialLock(),
      log,
      state,
      instance: instanceIDOf(instanceHomeOf(homeOf(deps.env, deps.userHome))),
      earlier: earlierRuleOf({ files, roots: runRootsOf(commonDir, settings), now: deps.now }),
      standing: runStandingOf({
        state: () => state,
        files,
        commonDir,
        scratchFolder: settings.scratchFolder,
        earlierFolders: settings.earlierScratchFolders,
      }),
      root: worktreesRootOf(mainClone, settings.worktreesFolder),
      legacyRoot: path.join(commonDir, settings.scratchFolder),
      sinkOf: sinkFactoryOf(files, {
        runFolder: (runID) => runFolderOf(commonDir, settings.scratchFolder, runID),
        scratchRoot: (runID) => scratchRootOf(mainClone, settings.worktreesFolder, runID),
      }),
    };
    const notes = await ctx.use(
      tried(
        cleanupRun({
          base,
          apply: flags.apply,
          recent: {
            roots: [base.root, base.legacyRoot],
            scratchMarks: [`/${SCRATCH_SUBFOLDER}/`, `/${LEGACY_SCRATCH_FOLDER}/`],
            scratchKeepDays: settings.retention.scratchKeepDays,
            modifiedAt: (entry) => deps.files.runs.modifiedAt(entry, ''),
            now: deps.now(),
          },
        }),
      ),
    );
    await ctx.use(log.flush());
    if (!notes.ok) {
      say(`contribute: the cleanup could not read the worktrees: ${notes.error.message}`);
      return FAILED;
    }
    for (const note of notes.value) say(cleanupLine(note, flags.apply));
    say(
      `contribute: ${String(notes.value.length)} worktrees of the director looked at${flags.apply ? '' : '; nothing was removed (add --apply to remove)'}.`,
    );
    return DONE;
  });
}
