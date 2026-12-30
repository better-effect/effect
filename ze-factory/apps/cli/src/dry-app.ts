import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { repositoryOf } from '@better-effect/zf-eligibility';
import { tried } from '@better-effect/zf-model';
import type { DirectorConfig, StateError, UsageError } from '@better-effect/zf-model';
import type { AppCheck } from '@better-effect/zf-tracker-github';
import type { ContributeDeps } from './cli-types.ts';

const NO_REPOSITORY = 'GitHub App: the repository is not known, so it was not checked';

type AppDeps = Pick<ContributeDeps, 'checkApp' | 'cwd' | 'files' | 'prompter'>;

function repositoryIn(deps: AppDeps, config: DirectorConfig): Op<string | undefined> {
  return op('dry-app-repository')(async (ctx) => {
    const file = path.join(deps.cwd, config.repositoryFile);
    const text = await ctx.use(tried(deps.files.readText(file)));
    const named = repositoryOf((text.ok ? text.value : undefined) ?? '');
    return named.kind === 'ok' ? named.value : undefined;
  });
}

function linesOf(found: AppCheck | undefined, deps: AppDeps): readonly string[] {
  if (found?.kind === 'refused') return found.lines;
  for (const line of found?.lines ?? []) deps.prompter.say(line);
  return [];
}

export function dryApp(
  deps: AppDeps,
  config: Op<DirectorConfig, StateError | UsageError>,
): Op<readonly string[]> {
  return op('dry-app')(async (ctx) => {
    const { checkApp } = deps;
    const read = await ctx.use(tried(config));
    if (checkApp === undefined || !read.ok || read.value.github?.app === undefined) return [];
    const repository = await ctx.use(repositoryIn(deps, read.value));
    if (repository === undefined) return [NO_REPOSITORY];
    return linesOf(await ctx.use(checkApp(repository)), deps);
  });
}
