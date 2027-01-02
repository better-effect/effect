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
import { parseResolutions } from './migration-resolutions.ts';
import { replayMigration } from './migration-journal.ts';

type Mode = 'migrate-labels' | 'apply-label-migration' | 'undo-label-migration';

function scopeOf(flags: Flags, runtime: MainRuntime, mode: Mode, name: string | undefined) {
  return op<{ errors: ContributeExit }>('migration-scope')(async (ctx) => {
    const policy = await ctx.use(labelSource(flags, runtime));
    const root = path.join(homeOf(process.env, homedir()), 'label-migration', policy.repository);
    if (name === undefined) return { policy, root, dir: root };
    const dir = path.join(root, `resolutions-${name}`);
    if (mode === 'undo-label-migration') return { policy, root, dir };
    const file = path.join(root, `${name}.md`);
    const text = await ctx.use(mapError(runtime.ownFiles.readText(file), toExit));
    const resolutions = parseResolutions(text ?? '');
    if (!resolutions)
      return ctx.fail(migrationFailure(`Missing or invalid resolution list in ${file}`));
    return { policy: { ...policy, resolutions }, root, dir };
  });
}

export function migrateLabels(
  flags: Flags,
  runtime: MainRuntime,
  mode: Mode,
  name?: string,
): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('migrate-labels')(async (ctx) => {
    const { policy, dir, root } = await ctx.use(scopeOf(flags, runtime, mode, name));
    const out = runtime.terminal.out;
    if (mode === 'migrate-labels') {
      await ctx.use(preview(policy, out));
      return 0;
    }
    const user = await ctx.use(maintainer(policy.maintainers));
    const files = directorFiles({
      home: root,
      commonDir: root,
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
