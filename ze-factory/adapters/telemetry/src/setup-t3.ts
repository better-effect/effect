import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fileState } from './airlocks/setup-system.ts';
import type { SetupError } from './errors.ts';
import type { OtelTarget } from './otel-target.ts';
import type { Setup } from './setup-context.ts';
import { mergeFile, mergeIfPresent, readDoc } from './setup-files.ts';
import { t3Missing, t3Set, t3Unset } from './setup-merges.ts';
import type { Doc, Prior } from './setup-merges.ts';
import { fileIs } from './setup-probes.ts';
import { T3_WANT } from './setup-texts.ts';

const NAME = 'T3 Code';

function setT3(doc: Doc, prior: Prior): void {
  t3Set(doc, prior, T3_WANT);
}

function unsetT3(doc: Doc, prior: Prior): void {
  t3Unset(doc, prior, T3_WANT);
}

function detect(setup: Setup): Op<boolean> {
  return op('setup-otel-detect-t3')(async ({ signal }) => {
    await yieldNow();
    return !signal.aborted && fileIs(fileState(setup.paths.t3), 'file');
  });
}

function check(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-t3')(async (ctx) => {
    const { paths, report } = setup;
    if (!(await ctx.use(detect(setup)))) {
      report.skip(`${NAME} settings not found`);
      return;
    }
    const missing = t3Missing(await ctx.use(readDoc(paths.t3)), T3_WANT);
    if (missing.length === 0)
      report.pass(`${NAME} (observability, grok and opencode environments)`);
    else report.fail(`${NAME}: missing ${missing.join(', ')}`);
  });
}

function enable(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-t3')(async (ctx) => {
    const { paths, report } = setup;
    if (await ctx.use(detect(setup)))
      await ctx.use(
        mergeFile(setup, paths.t3, setT3, 'T3 observability and provider environments'),
      );
    else report.skip(`${NAME} settings not found (${paths.t3})`);
  });
}

function disable(setup: Setup): Op<void, SetupError> {
  return mergeIfPresent(
    setup,
    setup.paths.t3,
    unsetT3,
    'removed T3 observability and provider environments',
  );
}

export const t3Target: OtelTarget = Object.freeze({
  id: 't3',
  displayName: NAME,
  detect,
  check,
  enable,
  disable,
});
