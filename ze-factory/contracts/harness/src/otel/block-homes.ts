import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
import type { SetupError } from './errors.ts';
import { readMarked } from './marked-block.ts';
import { readPrior, restoreText, writePrior } from './setup-files.ts';
import type { Prior } from './setup-merges.ts';
import type { OtelSetup } from './target.ts';
import { rewriteRefusal, sameOwned } from './toml-guard.ts';
import type { OwnedKeys } from './toml-guard.ts';

export type SavedTexts = ReadonlyMap<string, string | undefined>;
export type BlockTexts = ReadonlyMap<string, string>;

export interface BlockRemoval {
  readonly name: string;
  readonly what: string;
  readonly section: string;
  readonly owned: OwnedKeys;
  readonly texts: BlockTexts;
  readonly hasBlock: (text: string) => boolean;
  readonly without: (text: string, saved: string) => string;
}

function changePrior(setup: OtelSetup, change: (prior: Prior) => void): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-change-prior')(async (ctx) => {
    const prior = await ctx.use(readPrior(setup));
    const before = JSON.stringify(prior);
    change(prior);
    if (JSON.stringify(prior) !== before) await ctx.use(writePrior(setup, prior));
  });
}

export function rememberBlock(
  setup: OtelSetup,
  section: string,
  file: string,
  saved: string | undefined,
): Op<void, SetupError> {
  return changePrior(setup, (prior) => {
    const files = prior[section] ?? {};
    if (files[file]?.had === true || (saved === undefined && Object.hasOwn(files, file))) return;
    files[file] = saved === undefined ? { had: false } : { had: true, value: saved };
    prior[section] = files;
  });
}

export function savedBlocks(setup: OtelSetup, section: string): Op<SavedTexts, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-saved-blocks')(async (ctx) => {
    const files = (await ctx.use(readPrior(setup)))[section] ?? {};
    return new Map(
      Object.entries(files).map(([file, before]) => [
        file,
        before.had && isString(before.value) ? before.value : undefined,
      ]),
    );
  });
}

export function wholeText(setup: OtelSetup, name: string, file: string): string | undefined {
  const read = readMarked(setup.system, file);
  if (read.kind === 'ok') return read.value;
  const why = read.kind === 'failure' ? read.error.message : `${file} cannot be read`;
  setup.report.fail(`${name} (${why})`);
  return undefined;
}

export function wholeTexts(
  setup: OtelSetup,
  name: string,
  files: readonly string[],
): BlockTexts | undefined {
  const each = [...new Set(files)].map((file) => [file, wholeText(setup, name, file)] as const);
  const whole = each.flatMap(([file, text]) => (text === undefined ? [] : [[file, text] as const]));
  return whole.length === each.length ? new Map(whole) : undefined;
}

export function lostMarkers(
  { paths }: OtelSetup,
  { name, section }: Pick<BlockRemoval, 'name' | 'section'>,
  file: string,
): string {
  return `${name} (${file} lost the markers of the director: delete its telemetry settings there, put back the text that "${section}" in ${paths.prior} has for this file, or delete that entry, and run this again)`;
}

export function removeBlocks(setup: OtelSetup, removal: BlockRemoval): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-blocks')(async (ctx) => {
    const { name, what, section, owned, texts, hasBlock, without } = removal;
    const known = await ctx.use(savedBlocks(setup, section));
    for (const file of texts.keys()) {
      const text = wholeText(setup, name, file);
      if (text === undefined || (!known.has(file) && !hasBlock(text))) continue;
      const saved = known.get(file) ?? '';
      const after = without(text, saved);
      const whole = hasBlock(text) || sameOwned(text, saved, owned);
      const problem = whole
        ? rewriteRefusal(name, { file, before: text, after, owned })
        : lostMarkers(setup, removal, file);
      if (problem !== undefined) {
        setup.report.fail(problem);
        continue;
      }
      if (hasBlock(text)) await ctx.use(restoreText(setup, file, after, what));
      await ctx.use(
        changePrior(setup, (prior) => {
          const { [file]: gone, ...rest } = prior[section] ?? {};
          if (gone !== undefined) prior[section] = rest;
        }),
      );
    }
  });
}
