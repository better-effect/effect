import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readText } from '../../airlocks/setup-system.ts';
import type { SetupError } from '../../errors.ts';
import type { OtelTarget } from '../../otel-target.ts';
import type { Setup } from '../../setup-context.ts';
import { hasTool, writeIfChanged } from '../../setup-files.ts';
import { valueOf } from '../../setup-probes.ts';
import { installedTarget } from '../../setup-target.ts';
import {
  hasGrokBlock,
  hasTelemetryTable,
  ownTableHasOtel,
  withGrokBlock,
  withoutGrokBlock,
} from './setup-grok.ts';

const NAME = 'Grok';

function detect(setup: Setup): Op<boolean> {
  return hasTool(setup.paths, 'grok', setup.paths.grokDir);
}

function check(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-grok')(async () => {
    const { paths, report } = setup;
    await yieldNow();
    const text = valueOf(readText(paths.grok)) ?? '';
    if (hasGrokBlock(text)) report.pass(`${NAME} (${paths.grok}, otel block in the config)`);
    else if (ownTableHasOtel(text))
      report.pass(`${NAME} (${paths.grok}, otel keys in its own [telemetry] table)`);
    else if (hasTelemetryTable(text))
      report.fail(
        `${NAME} (${paths.grok} has its own [telemetry] table: set the otel_* keys by hand)`,
      );
    else report.fail(`${NAME} (${paths.grok}: our otel block is missing)`);
  });
}

function enable(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-grok')(async (ctx) => {
    const { paths, report } = setup;
    const current = valueOf(readText(paths.grok)) ?? '';
    if (!hasGrokBlock(current) && ownTableHasOtel(current)) {
      report.pass(`${NAME} (${paths.grok}, otel keys in its own [telemetry] table)`);
      return;
    }
    const next = withGrokBlock(current);
    if (next === undefined) {
      report.fail(
        `${NAME} (${paths.grok} has its own [telemetry] table: set the otel_* keys by hand)`,
      );
      return;
    }
    await ctx.use(writeIfChanged(setup, paths.grok, next, `${NAME} telemetry otel_* keys`));
  });
}

function disable(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-disable-grok')(async (ctx) => {
    const current = valueOf(readText(setup.paths.grok));
    if (current === undefined || !hasGrokBlock(current)) return;
    await ctx.use(
      writeIfChanged(
        setup,
        setup.paths.grok,
        withoutGrokBlock(current),
        `removed ${NAME} otel keys`,
      ),
    );
  });
}

export const grokTarget: OtelTarget = Object.freeze(
  installedTarget({
    id: 'grok',
    displayName: NAME,
    detect,
    check,
    enable,
    disable,
  }),
);
