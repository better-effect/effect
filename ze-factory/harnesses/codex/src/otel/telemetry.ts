import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  harnessHomeOf,
  hasTool,
  installedTarget,
  parseToml,
  readIfThere,
  rewriteRefusal,
  rememberAbsent,
  rememberBlock,
  removeBlocks,
  savedBlocks,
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
import { CODEX_BINARY, CODEX_FOLDER, CODEX_HOME_VARIABLE } from '../binary.ts';

const NAME = 'Codex';
const BLOCKS = 'codex-block';
const LEGACY_FILE = 'prior-codex-otel.toml';
const UNKNOWN_HOME =
  'keeps the [otel] text of a Codex home that is not known here: name that home in CODEX_HOME and run this again, or put the text back by hand and delete the file';

function configIn(folder: string): string {
  return path.join(folder, 'config.toml');
}

function configFile(setup: OtelSetup): string {
  const named = setup.env[CODEX_HOME_VARIABLE];
  const { home } = setup.paths;
  return configIn(path.resolve(harnessHomeOf({ named, userHome: home, folder: CODEX_FOLDER })));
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
    const file = configFile(setup);
    const read = readIfThere(setup.system, file);
    if (read.kind !== 'ok') {
      setup.report.fail(`${NAME} (${file} cannot be read)`);
      return;
    }
    const current = read.value;
    const rest = withoutOtel(current ?? '');
    const next = rest === '' ? CODEX_BLOCK : `${rest}\n\n${CODEX_BLOCK}`;
    const rewrite = { file, before: current ?? '', after: next, owned: OTEL_OWNED };
    const refusal = rewriteRefusal(NAME, rewrite);
    if (refusal !== undefined) {
      setup.report.fail(refusal);
      return;
    }
    const saved = current !== undefined && hasBlock(current) ? undefined : otelOnly(current ?? '');
    await ctx.use(rememberBlock(setup, BLOCKS, file, saved));
    await ctx.use(rememberAbsent(setup, file));
    await ctx.use(writeIfChanged(setup, file, next, `${NAME} [otel]`));
  });
}

function disable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-disable-codex')(async (ctx) => {
    const { system, paths, report } = setup;
    const saved = await ctx.use(savedBlocks(setup, BLOCKS));
    const standard = configIn(path.join(paths.home, CODEX_FOLDER));
    const files = [...new Set([configFile(setup), standard, ...saved.keys()])];
    const legacyFile = path.join(paths.base, LEGACY_FILE);
    const legacy = valueOf(system.readText(legacyFile));
    const unsaved = files.filter(
      (file) => saved.get(file) === undefined && hasBlock(valueOf(system.readText(file)) ?? ''),
    );
    const heir = unsaved.length === 1 ? unsaved[0] : undefined;
    const clean = await ctx.use(
      removeBlocks(setup, {
        name: NAME,
        what: `removed ${NAME} [otel]`,
        section: BLOCKS,
        owned: OTEL_OWNED,
        files,
        hasBlock,
        without: (text, file) => {
          const prior = trimmed(saved.get(file) ?? (file === heir ? legacy : undefined) ?? '');
          return prior === '' ? withoutOtel(text) : `${withoutOtel(text)}\n\n${prior}`;
        },
      }),
    );
    if (legacy === undefined || !clean) return;
    if (heir === undefined) report.fail(`${NAME} (${legacyFile} ${UNKNOWN_HOME})`);
    else await ctx.use(step(system.removePath(legacyFile)));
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
