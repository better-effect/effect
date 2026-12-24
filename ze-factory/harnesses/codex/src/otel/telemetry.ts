import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  fileIs,
  hasTool,
  installedTarget,
  parseToml,
  PRIVATE_FILE,
  rewriteRefusal,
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
  codexTelemetryKept,
  hasBlock,
  OTEL_OWNED,
  otelOnly,
  withoutOtel,
} from './setup-codex.ts';
import { CODEX_BINARY, CODEX_HOME_VARIABLE } from '../binary.ts';

const NAME = 'Codex';
const PRIOR_FILE = 'prior-codex-otel.toml';

function configFile(setup: OtelSetup): string {
  const folder = setup.env[CODEX_HOME_VARIABLE] ?? path.join(setup.paths.home, '.codex');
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
    const parsed = parseToml(text);
    if (parsed.kind === 'failure') setup.report.fail(`${NAME} (${file}: ${parsed.error.message})`);
    else if (hasBlock(text) && codexTelemetryKept(text))
      setup.report.pass(`${NAME} (${file}, one [otel] table)`);
    else setup.report.fail(`${NAME} (${file}: our block is missing or damaged)`);
  });
}

function enable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-codex')(async (ctx) => {
    const { system } = setup;
    const file = configFile(setup);
    const current = valueOf(system.readText(file));
    const rest = withoutOtel(current ?? '');
    const next = rest === '' ? CODEX_BLOCK : `${rest}\n\n${CODEX_BLOCK}`;
    const rewrite = { file, before: current ?? '', after: next, owned: OTEL_OWNED };
    const refusal = rewriteRefusal(NAME, rewrite);
    if (refusal !== undefined) {
      setup.report.fail(refusal);
      return;
    }
    if (
      current !== undefined &&
      !fileIs(system.fileState(priorFile(setup)), 'file') &&
      !hasBlock(current)
    )
      await ctx.use(step(system.writeText(priorFile(setup), otelOnly(current), PRIVATE_FILE)));
    await ctx.use(rememberAbsent(setup, file));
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
      const rewrite = { file, before: current, after: next, owned: OTEL_OWNED };
      const refusal = rewriteRefusal(NAME, rewrite);
      if (refusal !== undefined) {
        setup.report.fail(refusal);
        return;
      }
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
