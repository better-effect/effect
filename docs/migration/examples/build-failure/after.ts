import { NamedError, op, run } from '@better-effect/core';
import { wire } from '@better-effect/wire';
import type { FactoryContext } from '@better-effect/wire';

class ConfigMissing extends NamedError('ConfigMissing') {}

/** Observable log of the keep or retry a failed build example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  let builds = 0;
  const readConfig = op<{ errors: ConfigMissing }>('readConfig')(async (c) => {
    builds += 1;
    if (builds === 1) return c.fail(new ConfigMissing());
    return 'ready';
  });
  const config = async (_deps: object, { use }: FactoryContext<ConfigMissing>) => use(readConfig);
  // The migration writes 'keep': like Effect, a failed build is reported again, not repeated.
  const kept = wire({ config }, { onBuildFailure: 'keep' });
  log.push(`kept:${(await run(kept)).kind}`);
  log.push(`kept:${(await run(kept)).kind}`);
  log.push(`builds:${String(builds)}`);
  builds = 0;
  // New code leaves the option out: the next use builds again.
  const retried = wire({ config });
  log.push(`retried:${(await run(retried)).kind}`);
  log.push(`retried:${(await run(retried)).kind}`);
  log.push(`builds:${String(builds)}`);
  return log;
}
