import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fileState, readText, writeText } from '../../airlocks/setup-system.ts';
import type { SetupError } from '../../errors.ts';
import type { OtelTarget } from '../../otel-target.ts';
import { PRIVATE_FILE } from '../../setup-context.ts';
import type { Setup } from '../../setup-context.ts';
import { hasTool, step, trimmed, writeIfChanged } from '../../setup-files.ts';
import { fileIs, valueOf } from '../../setup-probes.ts';
import { installedTarget } from '../../setup-target.ts';
import { CODEX_BLOCK, hasBlock, otelOnly, otelTableCount, withoutOtel } from './setup-codex.ts';

const NAME = 'Codex';

function detect(setup: Setup): Op<boolean> {
  return hasTool(setup.paths, 'codex', path.dirname(setup.paths.codex));
}

function check(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-codex')(async () => {
    const { paths, report } = setup;
    await yieldNow();
    const text = valueOf(readText(paths.codex)) ?? '';
    const tables = otelTableCount(text);
    if (hasBlock(text) && tables === 1) report.pass(`${NAME} (${paths.codex}, one [otel] table)`);
    else
      report.fail(`${NAME} (${paths.codex}: our block missing or ${String(tables)} [otel] tables)`);
  });
}

function enable(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-codex')(async (ctx) => {
    const { paths } = setup;
    const current = valueOf(readText(paths.codex));
    if (current !== undefined && !fileIs(fileState(paths.priorCodex), 'file') && !hasBlock(current))
      await ctx.use(step(writeText(paths.priorCodex, otelOnly(current), PRIVATE_FILE)));
    const next = current === undefined ? CODEX_BLOCK : `${withoutOtel(current)}\n\n${CODEX_BLOCK}`;
    await ctx.use(writeIfChanged(setup, paths.codex, next, `${NAME} [otel]`));
  });
}

function disable(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-disable-codex')(async (ctx) => {
    const { paths } = setup;
    const current = valueOf(readText(paths.codex));
    if (current === undefined || !hasBlock(current)) return;
    const prior = trimmed(valueOf(readText(paths.priorCodex)) ?? '');
    const rest = withoutOtel(current);
    const next = prior === '' ? rest : `${rest}\n\n${prior}`;
    await ctx.use(writeIfChanged(setup, paths.codex, next, `removed ${NAME} [otel]`));
  });
}

export const codexTarget: OtelTarget = Object.freeze(
  installedTarget({
    id: 'codex',
    displayName: NAME,
    detect,
    check,
    enable,
    disable,
  }),
);
