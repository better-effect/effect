import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  fileIs,
  mergeFile,
  mergeIfPresent,
  readDoc,
  t3Missing,
  t3Set,
  t3Unset,
  T3_OBSERVED,
  T3_WANT,
} from '@better-effect/zf-harness-contract/otel';
import type {
  Doc,
  OtelSetup,
  OtelTarget,
  Prior,
  SetupError,
} from '@better-effect/zf-harness-contract/otel';

const NAME = 'T3 Code';

function settingsFile(setup: OtelSetup): string {
  return (
    setup.env['T3_SETTINGS'] ?? path.join(setup.paths.home, '.t3', 'userdata', 'settings.json')
  );
}

function setT3(doc: Doc, prior: Prior): void {
  t3Set(doc, prior, T3_WANT);
}

function unsetT3(doc: Doc, prior: Prior): void {
  t3Unset(doc, prior, T3_WANT);
}

function detect(setup: OtelSetup): Op<boolean> {
  return op('setup-otel-detect-t3')(async ({ signal }) => {
    await yieldNow();
    return !signal.aborted && fileIs(setup.system.fileState(settingsFile(setup)), 'file');
  });
}

function check(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-t3')(async (ctx) => {
    const { report } = setup;
    if (!(await ctx.use(detect(setup)))) {
      report.skip(`${NAME} settings not found`);
      return;
    }
    const missing = t3Missing(await ctx.use(readDoc(setup, settingsFile(setup))), T3_WANT);
    if (missing.length === 0) report.pass(`${NAME} (${T3_OBSERVED})`);
    else report.fail(`${NAME}: missing ${missing.join(', ')}`);
  });
}

function enable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-t3')(async (ctx) => {
    const { report } = setup;
    if (await ctx.use(detect(setup)))
      await ctx.use(
        mergeFile(setup, settingsFile(setup), setT3, 'T3 observability and provider environments'),
      );
    else report.skip(`${NAME} settings not found (${settingsFile(setup)})`);
  });
}

function disable(setup: OtelSetup): Op<void, SetupError> {
  return mergeIfPresent(
    setup,
    settingsFile(setup),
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
