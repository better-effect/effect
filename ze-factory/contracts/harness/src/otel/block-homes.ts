import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
import type { SetupError } from './errors.ts';
import { readMarked, splitBlock } from './marked-block.ts';
import { namesByFile, realPathOr, uniqueByRealPath } from './session-files.ts';
import { readPrior, restoreText, trimmed, valueOf, writePrior } from './setup-files.ts';
import { createdNames } from './setup-merges.ts';
import type { Prior } from './setup-merges.ts';
import type { OtelSetup } from './target.ts';
import { parseToml, rewriteRefusal, sameOwned } from './toml-guard.ts';
import type { OwnedKeys, TomlRewrite } from './toml-guard.ts';

export type SavedTexts = ReadonlyMap<string, string | undefined>;
export type BlockTexts = ReadonlyMap<string, string>;

export interface BlockRemoval {
  readonly name: string;
  readonly what: string;
  readonly section: string;
  readonly owned: OwnedKeys;
  readonly marker: string;
  readonly files: readonly string[];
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

interface Rewritten {
  readonly file: string;
  readonly text: string;
  readonly saved: string;
  readonly after: string;
}

function heldOutside(text: string, marker: string, owned: OwnedKeys): boolean {
  if (parseToml(text).kind !== 'ok') return false;
  const inside = splitBlock(text, marker, () => true).inside.join('\n');
  return !sameOwned(inside, text, owned);
}

export function checkToml(
  setup: OtelSetup,
  name: string,
  file: string,
  judge: (report: OtelSetup['report'], file: string, text: string) => void,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-toml')(async () => {
    await yieldNow();
    const text = valueOf(setup.system.readText(file)) ?? '';
    const parsed = parseToml(text);
    if (parsed.kind === 'failure') setup.report.fail(`${name} (${file}: ${parsed.error.message})`);
    else judge(setup.report, file, text);
  });
}

export function markedProblem(
  name: string,
  rewrite: TomlRewrite,
  marker: string,
): string | undefined {
  const { file, before, owned } = rewrite;
  if (heldOutside(before, marker, owned)) {
    return `${name} (${file} is left as it is: it has settings of the director outside its markers, so move them back between the markers or delete them, and run this again)`;
  }
  return rewriteRefusal(name, rewrite);
}

function removalProblem(
  setup: OtelSetup,
  removal: BlockRemoval,
  { file, text, saved, after }: Rewritten,
): string | undefined {
  const { name, owned, marker, hasBlock } = removal;
  const rewrite = { file, before: text, after, owned };
  if (hasBlock(text)) return markedProblem(name, rewrite, marker);
  if (!sameOwned(text, saved, owned)) return lostMarkers(setup, removal, file);
  return rewriteRefusal(name, rewrite);
}

function savedTexts(known: SavedTexts, names: readonly string[]): readonly string[] {
  const defined = names.flatMap((each) => {
    const saved = known.get(each);
    return saved === undefined ? [] : [[trimmed(saved), saved] as const];
  });
  return [...new Map(defined).values()];
}

function removeFrom(
  setup: OtelSetup,
  removal: BlockRemoval,
  known: SavedTexts,
  { file, names }: { readonly file: string; readonly names: readonly string[] },
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-block')(async (ctx) => {
    const { name, what, section, hasBlock, without } = removal;
    const text = wholeText(setup, name, file);
    if (text === undefined || (!names.some((each) => known.has(each)) && !hasBlock(text))) return;
    const [saved = '', ...others] = savedTexts(known, names);
    if (others.length > 0) {
      setup.report.fail(
        `${name} (${names.join(' and ')} are one file and their saved settings differ, so nothing changes: keep the right entry in "${section}" in ${setup.paths.prior}, delete the other and run this again)`,
      );
      return;
    }
    const after = without(text, saved);
    const problem = removalProblem(setup, removal, { file, text, saved, after });
    if (problem !== undefined) {
      setup.report.fail(problem);
      return;
    }
    if (hasBlock(text)) await ctx.use(restoreText(setup, file, after, what, names));
    await ctx.use(forgetBlocks(setup, section, names));
  });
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
    const { section, files, texts } = removal;
    const known = await ctx.use(savedBlocks(setup, section));
    const created = createdNames(await ctx.use(readPrior(setup)));
    const { realPath } = setup.system;
    const found = namesByFile(realPath, [...files, ...known.keys(), ...created]);
    for (const file of texts.keys()) {
      const names = found.get(realPathOr(realPath, file)) ?? [file];
      await ctx.use(removeFrom(setup, removal, known, { file, names }));
    }
  });
}
