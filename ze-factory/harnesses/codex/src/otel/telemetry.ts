import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  harnessHomeOf,
  hasTool,
  installedTarget,
  checkToml,
  lostMarkers,
  markedProblem,
  markerProblem,
  rewriteRefusal,
  rememberAbsent,
  rememberBlock,
  removeBlocks,
  sameOwned,
  savedBlocks,
  step,
  trimmed,
  wholeText,
  wholeTexts,
  writeIfChanged,
} from '@better-effect/zf-harness-contract/otel';
import type {
  BlockTexts,
  OtelSetup,
  OtelTarget,
  SetupError,
} from '@better-effect/zf-harness-contract/otel';
import {
  CODEX_BLOCK,
  CODEX_BLOCK_NAME,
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
  'has the earlier [otel] text of one Codex home, and it is not clear which one: name that home in CODEX_HOME and run this again, or copy the text, delete the file, run this again and put the text back by hand';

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

function judge(report: OtelSetup['report'], file: string, text: string): void {
  const marked = hasBlock(text) && markerProblem(text) === undefined;
  const rewrite = { file, before: text, after: withoutOtel(text), owned: OTEL_OWNED };
  const problem = marked ? markedProblem(NAME, rewrite, CODEX_BLOCK_NAME) : undefined;
  if (problem !== undefined) report.fail(problem);
  else if (marked && codexTelemetryKept(text)) report.pass(`${NAME} (${file}, one [otel] table)`);
  else report.fail(`${NAME} (${file}: our block is missing or damaged)`);
}

function enable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-enable-codex')(async (ctx) => {
    const file = configFile(setup);
    const current = wholeText(setup, NAME, file);
    if (current === undefined) return;
    const rest = withoutOtel(current);
    const next = rest === '' ? CODEX_BLOCK : `${rest}\n\n${CODEX_BLOCK}`;
    const rewrite = { file, before: current, after: next, owned: OTEL_OWNED };
    const refusal = rewriteRefusal(NAME, rewrite);
    if (refusal !== undefined) {
      setup.report.fail(refusal);
      return;
    }
    const known = await ctx.use(savedBlocks(setup, BLOCKS));
    const own = ['', known.get(file) ?? ''].some((each) => sameOwned(current, each, OTEL_OWNED));
    if (known.has(file) && !hasBlock(current) && !own) {
      setup.report.fail(lostMarkers(setup, { name: NAME, section: BLOCKS }, file));
      return;
    }
    const saved = hasBlock(current) ? undefined : otelOnly(current);
    await ctx.use(rememberBlock(setup, BLOCKS, file, saved));
    await ctx.use(rememberAbsent(setup, file));
    await ctx.use(writeIfChanged(setup, file, next, `${NAME} [otel]`));
  });
}

function adoptLegacy(setup: OtelSetup, texts: BlockTexts): Op<boolean, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-adopt-codex')(async (ctx) => {
    const { system, paths, report } = setup;
    const legacyFile = path.join(paths.base, LEGACY_FILE);
    const legacy = wholeText(setup, NAME, legacyFile);
    if (legacy === undefined) return false;
    const saved = await ctx.use(savedBlocks(setup, BLOCKS));
    const unsaved = [...texts].filter(
      ([file, text]) => hasBlock(text) && saved.get(file) === undefined,
    );
    const adopted = unsaved.length === 0 && [...saved.values()].includes(legacy);
    if (trimmed(legacy) !== '' && !adopted) {
      const [heir, ...others] = unsaved;
      if (heir === undefined || others.length > 0) {
        report.fail(`${NAME} (${legacyFile} ${UNKNOWN_HOME})`);
        return false;
      }
      await ctx.use(rememberBlock(setup, BLOCKS, heir[0], legacy));
    }
    await ctx.use(step(system.removePath(legacyFile)));
    return true;
  });
}

function disable(setup: OtelSetup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-disable-codex')(async (ctx) => {
    const standard = configIn(path.join(setup.paths.home, CODEX_FOLDER));
    const saved = await ctx.use(savedBlocks(setup, BLOCKS));
    const files = [...saved.keys(), configFile(setup), standard];
    const texts = wholeTexts(setup, NAME, files);
    if (texts === undefined || !(await ctx.use(adoptLegacy(setup, texts)))) return;
    await ctx.use(
      removeBlocks(setup, {
        name: NAME,
        what: `removed ${NAME} [otel]`,
        section: BLOCKS,
        owned: OTEL_OWNED,
        marker: CODEX_BLOCK_NAME,
        files,
        texts,
        hasBlock,
        without: (text, before) => {
          const prior = trimmed(before);
          return prior === '' ? withoutOtel(text) : `${withoutOtel(text)}\n\n${prior}`;
        },
      }),
    );
  });
}

export const codexTarget: OtelTarget = Object.freeze(
  installedTarget({
    id: 'codex',
    displayName: NAME,
    detect,
    check: (setup) => checkToml(setup, NAME, configFile(setup), judge),
    enable,
    disable,
  }),
);
