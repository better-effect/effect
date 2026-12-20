import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fileState } from '../../airlocks/setup-system.ts';
import type { SetupError } from '../../errors.ts';
import type { OtelTarget } from '../../otel-target.ts';
import type { Setup } from '../../setup-context.ts';
import { hasTool, mergeFile, mergeIfPresent, readDoc } from '../../setup-files.ts';
import { opencodeHas, opencodeSet, opencodeUnset } from '../../setup-merges.ts';
import { fileIs } from '../../setup-probes.ts';
import { installedTarget } from '../../setup-target.ts';

const NAME = 'OpenCode';

function configFile(setup: Setup): Op<string> {
  return op('setup-otel-opencode-file')(async () => {
    await yieldNow();
    const candidates = [
      path.join(setup.paths.opencodeDir, 'opencode.jsonc'),
      path.join(setup.paths.opencodeDir, 'opencode.json'),
    ];
    return candidates.find((entry) => fileIs(fileState(entry), 'file')) ?? candidates[0] ?? '';
  });
}

function detect(setup: Setup): Op<boolean> {
  return hasTool(setup.paths, 'opencode', setup.paths.opencodeDir);
}

function check(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-opencode')(async (ctx) => {
    const file = await ctx.use(configFile(setup));
    const doc = await ctx.use(readDoc(file));
    if (opencodeHas(doc)) setup.report.pass(`${NAME} (${file})`);
    else setup.report.fail(`${NAME} (${file})`);
  });
}

function enable(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-opencode')(async (ctx) => {
    const file = await ctx.use(configFile(setup));
    await ctx.use(mergeFile(setup, file, opencodeSet, `${NAME} experimental.openTelemetry`));
  });
}

function disable(setup: Setup): Op<void, SetupError> {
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
