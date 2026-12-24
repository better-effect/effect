import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  fileIs,
  hasTool,
  installedTarget,
  PRIVATE_FILE,
  rememberAbsent,
  restoreText,
  step,
  trimmed,
  valueOf,
  writeIfChanged,
} from '@better-effect/zf-harness-contract/otel';
import type { OtelSetup, OtelTarget, SetupError } from '@better-effect/zf-harness-contract/otel';
import {
  CODEX_BLOCK,
  hasBlock,
  hasOtelKey,
  otelOnly,
  otelTableCount,
  withoutOtel,
} from './setup-codex.ts';
import { CODEX_BINARY } from '../binary.ts';

const NAME = 'Codex';
const PRIOR_FILE = 'prior-codex-otel.toml';
const OWN_KEY = 'has an own otel key above the first table: move it into an [otel] table';

function configFile(setup: OtelSetup): string {
  const folder = setup.env['CODEX_HOME'] ?? path.join(setup.paths.home, '.codex');
  return path.join(folder, 'config.toml');
}

function priorFile(setup: OtelSetup): string {
  return path.join(setup.paths.base, PRIOR_FILE);
}

function detect(setup: OtelSetup): Op<boolean> {
  return hasTool(setup, CODEX_BINARY, path.dirname(configFile(setup)));
}

function check(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-codex')(async () => {
    const file = configFile(setup);
    await yieldNow();
    const text = valueOf(setup.system.readText(file)) ?? '';
    const tables = otelTableCount(text);
    if (hasOtelKey(text)) setup.report.fail(`${NAME} (${file} ${OWN_KEY})`);
    else if (hasBlock(text) && tables === 1)
      setup.report.pass(`${NAME} (${file}, one [otel] table)`);
    else
      setup.report.fail(`${NAME} (${file}: our block missing or ${String(tables)} [otel] tables)`);
  });
}

function enable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-codex')(async (ctx) => {
    const { system } = setup;
    const file = configFile(setup);
    const current = valueOf(system.readText(file));
    if (hasOtelKey(current ?? '')) {
      setup.report.fail(`${NAME} (${file} ${OWN_KEY})`);
      return;
    }
    if (
      current !== undefined &&
      !fileIs(system.fileState(priorFile(setup)), 'file') &&
      !hasBlock(current)
    )
      await ctx.use(step(system.writeText(priorFile(setup), otelOnly(current), PRIVATE_FILE)));
    await ctx.use(rememberAbsent(setup, file));
    const rest = current === undefined ? '' : withoutOtel(current);
    const next = rest === '' ? CODEX_BLOCK : `${rest}\n\n${CODEX_BLOCK}`;
    await ctx.use(writeIfChanged(setup, file, next, `${NAME} [otel]`));
  });
}

function disable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-disable-codex')(async (ctx) => {
    const { system } = setup;
    const file = configFile(setup);
    const current = valueOf(system.readText(file));
    if (current !== undefined && hasBlock(current)) {
      const prior = trimmed(valueOf(system.readText(priorFile(setup))) ?? '');
      const rest = withoutOtel(current);
      const next = prior === '' ? rest : `${rest}\n\n${prior}`;
      await ctx.use(restoreText(setup, file, next, `removed ${NAME} [otel]`));
    }
    await ctx.use(step(system.removePath(priorFile(setup))));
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
