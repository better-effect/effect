import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tried } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { gitMakerOf, mainCloneIn } from './main-wiring.ts';
import { repositoryOfOrigin } from './supervisor-heal.ts';
import type { HealTarget } from './supervisor-heal.ts';

export interface OpenInput {
  readonly exec: Exec;
  readonly env: Environment;
  readonly cwd: string;
}

export function healOpenOf(input: OpenInput): () => Op<HealTarget | undefined> {
  const make = gitMakerOf({ exec: input.exec, env: input.env });
  return () =>
    op('heal-open')(async (ctx) => {
      const clone = await ctx.use(tried(mainCloneIn(input)(input.cwd)));
      if (!clone.ok) return undefined;
      const url = await ctx.use(
        tried(make(clone.value, '').configValue(clone.value, 'remote.origin.url')),
      );
      const repository =
        url.ok && url.value !== undefined ? repositoryOfOrigin(url.value) : undefined;
      if (repository === undefined) return undefined;
      return { git: make(clone.value, repository), mainClone: clone.value };
    });
}
