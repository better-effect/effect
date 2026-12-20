import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  fileIs,
  hasTool,
  installedTarget,
  mergeFile,
  mergeIfPresent,
  opencodeHas,
  opencodeSet,
  opencodeUnset,
  readDoc,
} from '@better-effect/zf-harness-contract/otel';
import type { OtelSetup, OtelTarget, SetupError } from '@better-effect/zf-harness-contract/otel';

const NAME = 'OpenCode';

function configFolder(setup: OtelSetup): string {
  return path.join(setup.paths.home, '.config', 'opencode');
}

function configFile(setup: OtelSetup): Op<string> {
  return op('setup-otel-opencode-file')(async () => {
    await yieldNow();
    const folder = configFolder(setup);
    const candidates = [path.join(folder, 'opencode.jsonc'), path.join(folder, 'opencode.json')];
    return (
      candidates.find((entry) => fileIs(setup.system.fileState(entry), 'file')) ??
      candidates[0] ??
      ''
    );
  });
}

function detect(setup: OtelSetup): Op<boolean> {
  return hasTool(setup, 'opencode', configFolder(setup));
}

function check(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-opencode')(async (ctx) => {
    const file = await ctx.use(configFile(setup));
    const doc = await ctx.use(readDoc(setup, file));
    if (opencodeHas(doc)) setup.report.pass(`${NAME} (${file})`);
    else setup.report.fail(`${NAME} (${file})`);
  });
}

function enable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-opencode')(async (ctx) => {
    const file = await ctx.use(configFile(setup));
    await ctx.use(mergeFile(setup, file, opencodeSet, `${NAME} experimental.openTelemetry`));
  });
}

function disable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-disable-opencode')(async (ctx) => {
    const file = await ctx.use(configFile(setup));
    await ctx.use(
      mergeIfPresent(setup, file, opencodeUnset, `removed ${NAME} experimental.openTelemetry`),
    );
  });
}

export const opencodeTarget: OtelTarget = Object.freeze(
  installedTarget({
    id: 'opencode',
    displayName: NAME,
    detect,
    check,
    enable,
    disable,
  }),
);
