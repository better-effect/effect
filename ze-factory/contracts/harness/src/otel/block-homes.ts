import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
import type { SetupError } from './errors.ts';
import { readMarked } from './marked-block.ts';
import { realPathOr, uniqueByRealPath } from './session-files.ts';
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
  const each = uniqueByRealPath(files, setup.system.realPath).map(
    (file) => [file, wholeText(setup, name, file)] as const,
  );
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

function namesOf(setup: OtelSetup, known: SavedTexts, file: string): readonly string[] {
  const realOf = (target: string): string => realPathOr(setup.system.realPath, target);
  const real = realOf(file);
  return [file, ...[...known.keys()].filter((each) => each !== file && realOf(each) === real)];
}

interface Rewritten {
  readonly file: string;
  readonly text: string;
  readonly saved: string;
  readonly after: string;
}

function removalProblem(
  setup: OtelSetup,
  removal: BlockRemoval,
  { file, text, saved, after }: Rewritten,
): string | undefined {
  const { name, owned, hasBlock } = removal;
  const marked = hasBlock(text);
  if (!marked && !sameOwned(text, saved, owned)) return lostMarkers(setup, removal, file);
  const refusal = rewriteRefusal(name, { file, before: text, after, owned });
  if (refusal !== undefined || !marked || sameOwned(after, saved, owned)) return refusal;
  return `${name} (${file} has settings of the director outside its markers, so the block is not removed: delete those settings there and run this again)`;
}

function forgetBlocks(
  setup: OtelSetup,
  section: string,
  names: readonly string[],
): Op<void, SetupError> {
  return changePrior(setup, (prior) => {
    const files = prior[section];
    if (files === undefined) return;
    prior[section] = Object.fromEntries(
      Object.entries(files).filter(([file]) => !names.includes(file)),
    );
  });
}

export function removeBlocks(setup: OtelSetup, removal: BlockRemoval): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-blocks')(async (ctx) => {
    const { name, what, section, texts, hasBlock, without } = removal;
    const known = await ctx.use(savedBlocks(setup, section));
    for (const file of texts.keys()) {
      const text = wholeText(setup, name, file);
      const names = namesOf(setup, known, file);
      if (text === undefined || (!names.some((each) => known.has(each)) && !hasBlock(text)))
        continue;
      const saved = names.map((each) => known.get(each)).find((each) => each !== undefined) ?? '';
      const after = without(text, saved);
      const problem = removalProblem(setup, removal, { file, text, saved, after });
      if (problem !== undefined) {
        setup.report.fail(problem);
        continue;
      }
      if (hasBlock(text)) await ctx.use(restoreText(setup, file, after, what));
      await ctx.use(forgetBlocks(setup, section, names));
    }
  });
}
