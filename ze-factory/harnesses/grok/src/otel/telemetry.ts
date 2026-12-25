import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  hasTool,
  installedTarget,
  checkToml,
  markedProblem,
  markerProblem,
  rewriteRefusal,
  rememberAbsent,
  rememberBlock,
  removeBlocks,
  savedBlocks,
  wholeText,
  wholeTexts,
  writeIfChanged,
} from '@better-effect/zf-harness-contract/otel';
import type { OtelSetup, OtelTarget, SetupError } from '@better-effect/zf-harness-contract/otel';
import {
  GROK_BLOCK_NAME,
  grokTelemetryKept,
  hasGrokBlock,
  hasTelemetryTable,
  TELEMETRY_OWNED,
  withGrokBlock,
  withoutGrokBlock,
} from './setup-grok.ts';
import { GROK_BINARY } from '../binary.ts';
import { GROK_FOLDER, grokHomeOf } from '../home.ts';

const NAME = 'Grok';
const BLOCKS = 'grok-block';

function configFolder(setup: OtelSetup): string {
  return path.resolve(grokHomeOf(setup.env, setup.paths.home));
}

function configIn(folder: string): string {
  return path.join(folder, 'config.toml');
}

function configFile(setup: OtelSetup): string {
  return configIn(configFolder(setup));
}

function detect(setup: OtelSetup): Op<boolean> {
  return hasTool(setup, GROK_BINARY, configFolder(setup));
}

function blockProblem(file: string, text: string): string | undefined {
  const rewrite = { file, before: text, after: withoutGrokBlock(text), owned: TELEMETRY_OWNED };
  return markedProblem(NAME, rewrite, GROK_BLOCK_NAME);
}

function judge(report: OtelSetup['report'], file: string, text: string): void {
  const marked = markerProblem(text) === undefined;
  const problem = marked && hasGrokBlock(text) ? blockProblem(file, text) : undefined;
  if (problem !== undefined) report.fail(problem);
  else if (marked && grokTelemetryKept(text)) {
    const where = hasGrokBlock(text)
      ? 'otel block in the config'
      : 'otel keys in its own [telemetry] table';
    report.pass(`${NAME} (${file}, ${where})`);
  } else if (marked && hasTelemetryTable(text))
    report.fail(`${NAME} (${file} has its own [telemetry] table: set the otel_* keys by hand)`);
  else report.fail(`${NAME} (${file}: our otel block is missing or damaged)`);
}

function enable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-grok')(async (ctx) => {
    const { report } = setup;
    const file = configFile(setup);
    const current = wholeText(setup, NAME, file);
    if (current === undefined) return;
    if (!hasGrokBlock(current) && grokTelemetryKept(current)) {
      report.pass(`${NAME} (${file}, otel keys in its own [telemetry] table)`);
      return;
    }
    const next = withGrokBlock(current);
    if (next === undefined) {
      report.fail(`${NAME} (${file} has its own [telemetry] table: set the otel_* keys by hand)`);
      return;
    }
    const rewrite = { file, before: current, after: next, owned: TELEMETRY_OWNED };
    const refusal = rewriteRefusal(NAME, rewrite);
    if (refusal !== undefined) {
      report.fail(refusal);
      return;
    }
    await ctx.use(rememberBlock(setup, BLOCKS, file, undefined));
    await ctx.use(rememberAbsent(setup, file));
    await ctx.use(writeIfChanged(setup, file, next, `${NAME} telemetry otel_* keys`));
  });
}

function disable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-disable-grok')(async (ctx) => {
    const saved = await ctx.use(savedBlocks(setup, BLOCKS));
    const standard = configIn(path.join(setup.paths.home, GROK_FOLDER));
    const files = [...saved.keys(), configFile(setup), standard];
    const texts = wholeTexts(setup, NAME, files);
    if (texts === undefined) return;
    await ctx.use(
      removeBlocks(setup, {
        name: NAME,
        what: `removed ${NAME} otel keys`,
        section: BLOCKS,
        owned: TELEMETRY_OWNED,
        marker: GROK_BLOCK_NAME,
        files,
        texts,
        hasBlock: hasGrokBlock,
        without: withoutGrokBlock,
      }),
    );
  });
}

export const grokTarget: OtelTarget = Object.freeze(
  installedTarget({
    id: 'grok',
    displayName: NAME,
    detect,
    check: (setup) => checkToml(setup, NAME, configFile(setup), judge),
    enable,
    disable,
  }),
);
