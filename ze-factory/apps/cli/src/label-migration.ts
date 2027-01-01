import type { Op } from '@better-effect/kernel';
import { homedir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { mapError } from '@better-effect/core';
import { op, causeOf, panic, settle } from '@better-effect/kernel';
import { directorFiles, startOfPid } from '@better-effect/zf-host-node';
import { homeOf } from '@better-effect/zf-model';
import type { Flags } from '@better-effect/zf-model';
import { labelSource, maintainer, request } from './label-sync.ts';
import type { ContributeExit } from './exit-report.ts';
import { isAlive, NO_SCRATCH } from './main-runtime.ts';
import type { MainRuntime } from './main-runtime.ts';
import { toExit } from './main-wiring.ts';
import { migrationFailure, preview } from './migration-github.ts';
import { replayMigration } from './migration-journal.ts';

type Mode = 'migrate-labels' | 'apply-label-migration' | 'undo-label-migration';

export function migrateLabels(
  flags: Flags,
  runtime: MainRuntime,
  mode: Mode,
): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('migrate-labels')(async (ctx) => {
    const policy = await ctx.use(labelSource(flags, runtime));
    const out = runtime.terminal.out;
    if (mode === 'migrate-labels') {
      await ctx.use(preview(policy, out));
      return 0;
    }
    const user = await ctx.use(maintainer(policy.maintainers));
    const dir = path.join(homeOf(process.env, homedir()), 'label-migration', policy.repository);
    const files = directorFiles({
      home: dir,
      commonDir: dir,
      scratchFolder: NO_SCRATCH,
      pid: process.pid,
      isAlive,
      startOf: startOfPid,
    });
    const names = await ctx.use(
      request(['--paginate', `${policy.endpoint}?per_page=100`, '--jq', '.[] | .name']),
    );
    const live = new Set(names.split('\n'));
    const missing = policy.catalog.filter((row) => !live.has(row.name));
    if (mode !== 'undo-label-migration' && missing.length > 0)
      return ctx.fail(migrationFailure('Sync the label catalog before migration'));
    if ((await ctx.use(mapError(files.state.lock(), toExit))) !== 'locked')
      return ctx.fail(migrationFailure('Another migration is active'));
    out(`${mode} in ${policy.repository} as ${user}`);
    const result = await ctx.use(
      settle(
        replayMigration(
          { dir, files: files.runs, policy, out, live },
          mode === 'undo-label-migration',
        ),
      ),
    );
    await ctx.use(mapError(files.state.unlock(), toExit));
    if (result.kind === 'failure') return ctx.fail(result.error);
    if (result.kind !== 'ok') return panic(causeOf(result));
    return result.value;
  });
}
