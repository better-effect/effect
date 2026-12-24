import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
import type { SetupError } from './errors.ts';
import { readMarked } from './marked-block.ts';
import { readPrior, restoreText, trimmed, writePrior } from './setup-files.ts';
import type { Prior } from './setup-merges.ts';
import type { OtelSetup } from './target.ts';
import { rewriteRefusal } from './toml-guard.ts';
import type { OwnedKeys } from './toml-guard.ts';

export type SavedTexts = ReadonlyMap<string, string | undefined>;
export type BlockTexts = ReadonlyMap<string, string>;

export interface BlockNote {
  readonly file: string;
  readonly saved: string | undefined;
  readonly ours: boolean;
}
export interface BlockRemoval {
  readonly name: string;
  readonly what: string;
  readonly section: string;
  readonly owned: OwnedKeys;
  readonly texts: BlockTexts;
  readonly hasBlock: (text: string) => boolean;
  readonly without: (text: string, saved: string) => string;
  readonly settled: (text: string, saved: string) => boolean;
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
  { file, saved, ours }: BlockNote,
): Op<void, SetupError> {
  return changePrior(setup, (prior) => {
    const files = prior[section] ?? {};
    const own = !ours && trimmed(saved ?? '') !== '';
    if (Object.hasOwn(files, file) && !own) return;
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

function removalProblem(
  { paths }: OtelSetup,
  { name, section, owned, hasBlock, without, settled }: BlockRemoval,
  { file, text, saved }: { readonly file: string; readonly text: string; readonly saved: string },
): string | undefined {
  if (hasBlock(text)) {
    return rewriteRefusal(name, { file, before: text, after: without(text, saved), owned });
  }
  return settled(text, saved)
    ? undefined
    : `${name} (${file} lost the markers of the director: delete its telemetry settings there, put back the text that "${section}" in ${paths.prior} has for this file, or delete that entry, and run this again)`;
}

export function removeBlocks(setup: OtelSetup, removal: BlockRemoval): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-blocks')(async (ctx) => {
    const { name, what, section, texts, hasBlock, without } = removal;
    const known = await ctx.use(savedBlocks(setup, section));
    for (const file of texts.keys()) {
      const text = wholeText(setup, name, file);
      if (text === undefined || (!known.has(file) && !hasBlock(text))) continue;
      const saved = known.get(file) ?? '';
      const problem = removalProblem(setup, removal, { file, text, saved });
      if (problem !== undefined) {
        setup.report.fail(problem);
        continue;
      }
      if (hasBlock(text)) await ctx.use(restoreText(setup, file, without(text, saved), what));
      await ctx.use(
        changePrior(setup, (prior) => {
          const { [file]: gone, ...rest } = prior[section] ?? {};
          if (gone !== undefined) prior[section] = rest;
        }),
      );
    }
  });
}
