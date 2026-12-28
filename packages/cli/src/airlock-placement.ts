import { dirname, posix, resolve } from 'node:path';
import { causeOf, op, panic } from '@better-effect/core';
import type { IdSource, Op } from '@better-effect/core';
import type { ESLint, Linter } from 'eslint';
import type { SourceFile } from 'typescript';
import type { AirlockPlacement } from './airlock-clashes.ts';
import { liftAirlocks, parseCaller, unmarkAirlocks } from './airlock-lift.ts';
import { markEntries, policyNotes } from './airlock-policy.ts';
import type { AirlockPolicy } from './airlock-policy.ts';
import { airlockTargetOf } from './airlock-target.ts';
import type { ProjectConfig } from './airlock-target.ts';
import { attempt } from './airlocks/attempt.ts';
import { writeAtomic } from './atomic-write.ts';
import { NO_RETRY_FILE, NO_RETRY_TEXT, isUsableHelper } from './no-retry-helper.ts';
import type { Ports } from './ports.ts';
import type { AirlockClash } from './report-model.ts';
import type { ImportExtension, SiteDraft } from './types.ts';
import { containmentOf, isInside, nearestReal } from './upgrade/guarded-ports.ts';

export interface PlacementInput {
  readonly cwd: string;
  readonly mark: string;
  readonly files: readonly string[];
  readonly borders: ReadonlyMap<string, readonly string[]>;
  readonly fail: (file: string, cause: unknown) => void;
}

interface MarkedFile {
  readonly file: string;
  readonly text: string;
}

interface LiftedFile extends MarkedFile {
  readonly source: SourceFile;
  readonly style: ImportExtension;
}

interface InlineFile extends MarkedFile {
  readonly reason: string;
}

interface Targets {
  readonly groups: ReadonlyMap<string, readonly LiftedFile[]>;
  readonly inline: readonly InlineFile[];
}

type Helper =
  | { readonly kind: 'ready'; readonly isNew: boolean }
  | { readonly kind: 'clash' }
  | { readonly kind: 'inline'; readonly reason: string }
  | { readonly kind: 'failed'; readonly cause: unknown };

const UNSAFE_PORTS = 'the file system cannot create a file safely';
const OUTSIDE = 'cannot confirm that the airlock folder is inside the project';

const readMarked = (input: PlacementInput, ports: Ports) =>
  op('readMarked')(async (): Promise<readonly MarkedFile[]> => {
    const marked: MarkedFile[] = [];
    for (const file of input.files) {
      const read = await attempt(async () => ports.fs.readText(resolve(input.cwd, file)));
      if (read.kind !== 'ok') input.fail(file, causeOf(read));
      else if (read.value.includes(input.mark)) marked.push({ file, text: read.value });
    }
    return marked;
  });

function targetsOf(input: PlacementInput, marked: readonly MarkedFile[]): Targets {
  const known = new Map<string, ProjectConfig>();
  const groups = new Map<string, LiftedFile[]>();
  const inline: InlineFile[] = [];
  for (const entry of marked) {
    const borders = input.borders.get(entry.file) ?? [];
    const source = parseCaller(entry.file, entry.text);
    const found = airlockTargetOf(input.cwd, entry.file, borders, known, source);
    if (found.kind === 'inline') {
      inline.push({ ...entry, reason: found.reason });
      continue;
    }
    const target = posix.join(found.folder, NO_RETRY_FILE);
    const group = groups.get(target) ?? [];
    group.push({ ...entry, source, style: found.style });
    groups.set(target, group);
  }
  return { groups, inline };
}

const isContained = (cwd: string, folder: string, ports: Ports) =>
  op('isContained')(async (ctx): Promise<boolean> => {
    const containment = containmentOf(ports.fs);
    const root = await attempt(async () => containment.realpath(cwd));
    const real = await ctx.use(nearestReal(folder, containment));
    return root.kind === 'ok' && real !== undefined && isInside(real, root.value);
  });

const existingHelper = (path: string, ports: Ports) =>
  op('existingHelper')(async (): Promise<Helper> => {
    const read = await attempt(async () => ports.fs.readText(path));
    return read.kind === 'ok' && isUsableHelper(read.value)
      ? { kind: 'ready', isNew: false }
      : { kind: 'clash' };
  });

const helperAt = (cwd: string, target: string, ports: Ports) =>
  op('helperAt')(async (ctx): Promise<Helper> => {
    const { createText, entryExists, realpath } = ports.fs;
    if (createText === undefined || entryExists === undefined || realpath === undefined) {
      return { kind: 'inline', reason: UNSAFE_PORTS };
    }
    const path = resolve(cwd, target);
    if (!(await ctx.use(isContained(cwd, dirname(path), ports)))) {
      return { kind: 'inline', reason: OUTSIDE };
    }
    const before = await attempt(async () => entryExists.call(ports.fs, path));
    if (before.kind !== 'ok') return { kind: 'inline', reason: OUTSIDE };
    if (before.value) return ctx.use(existingHelper(path, ports));
    const created = await attempt(async () => createText.call(ports.fs, path, NO_RETRY_TEXT));
    if (created.kind === 'ok') return { kind: 'ready', isNew: true };
    const after = await attempt(async () => entryExists.call(ports.fs, path));
    return after.kind === 'ok' && after.value
      ? ctx.use(existingHelper(path, ports))
      : { kind: 'failed', cause: causeOf(created) };
  });

const writeCalls = (
  input: PlacementInput,
  files: readonly MarkedFile[],
  ports: Ports,
  lift: (entry: MarkedFile) => string | undefined,
) =>
  op('writeCalls')(async (ctx): Promise<void> => {
    for (const entry of files) {
      const text = lift(entry);
      if (text === undefined) continue;
      const path = resolve(input.cwd, entry.file);
      const written = await attempt(async () => ctx.use(writeAtomic(ports, path, text)));
      if (written.kind !== 'ok') input.fail(entry.file, causeOf(written));
    }
  });

const placeGroup = (
  input: PlacementInput,
  target: string,
  files: readonly LiftedFile[],
  ports: Ports,
) =>
  op('placeGroup')(async (ctx): Promise<Helper> => {
    const { cwd, mark } = input;
    const helper = await ctx.use(helperAt(cwd, target, ports));
    if (helper.kind === 'failed') input.fail(target, helper.cause);
    if (helper.kind !== 'ready') {
      await ctx.use(writeCalls(input, files, ports, ({ text }) => unmarkAirlocks(text, mark)));
      return helper;
    }
    for (const entry of files) {
      const lift = (): string | undefined => liftAirlocks({ ...entry, mark, target });
      await ctx.use(writeCalls(input, [entry], ports, lift));
    }
    return helper;
  });

function inlineNotes(inline: readonly Omit<InlineFile, 'text'>[]): readonly string[] {
  const reasons = [...new Set(inline.map(({ reason }) => reason))];
  return reasons.map((reason) => {
    const files = inline.filter((entry) => entry.reason === reason).map(({ file }) => file);
    return `codemod: airlocks stay inline in ${files.join(', ')}: ${reason}`;
  });
}

export const unmarkFiles = (input: PlacementInput, ports: Ports): Op<void> =>
  op('unmarkFiles')(async (ctx): Promise<void> => {
    const marked = await ctx.use(readMarked(input, ports));
    await ctx.use(writeCalls(input, marked, ports, ({ text }) => unmarkAirlocks(text, input.mark)));
  });

export function withNotes(
  placement: AirlockPlacement | undefined,
  notes: readonly string[],
): AirlockPlacement | undefined {
  const { written, clashes, notes: known } = placement ?? { written: [], clashes: [], notes: [] };
  const all = [...known, ...notes];
  return written.length + clashes.length + all.length === 0
    ? undefined
    : { written, clashes, notes: all };
}

export const placeAirlocks = (
  input: PlacementInput,
  ports: Ports,
): Op<AirlockPlacement | undefined> =>
  op('placeAirlocks')(async (ctx): Promise<AirlockPlacement | undefined> => {
    const { groups, inline } = targetsOf(input, await ctx.use(readMarked(input, ports)));
    await ctx.use(writeCalls(input, inline, ports, ({ text }) => unmarkAirlocks(text, input.mark)));
    const written: string[] = [];
    const clashes: AirlockClash[] = [];
    const kept: Omit<InlineFile, 'text'>[] = [...inline];
    for (const [target, group] of groups) {
      const files = group.map(({ file }) => file);
      const helper = await ctx.use(placeGroup(input, target, group, ports));
      if (helper.kind === 'ready' && helper.isNew) written.push(target);
      if (helper.kind === 'clash') clashes.push({ path: target, inlineFiles: files });
      if (helper.kind === 'inline') {
        kept.push(...files.map((file) => ({ file, reason: helper.reason })));
      }
    }
    return withNotes({ written, clashes, notes: inlineNotes(kept) }, []);
  });

interface AirlockRun {
  readonly cwd: string;
  readonly ports: Ports;
  readonly plugin: ESLint.Plugin;
  readonly rules: Linter.RulesRecord;
  readonly perFile: readonly Linter.Config[];
  readonly ruleOptions: Readonly<Record<string, unknown>>;
  readonly changed: ReadonlySet<string>;
}

interface Fixed {
  readonly applied: readonly SiteDraft[];
}

type Placed<Value> = Value & { readonly airlockPlacement: AirlockPlacement | undefined };

export const fixAndPlace = <Run extends AirlockRun, Value extends Fixed>(
  run: Run,
  policy: AirlockPolicy,
  fail: (file: string, cause: unknown) => void,
  fix: (marked: Run) => Op<Value>,
): Op<Placed<Value>, never, { ids: IdSource }> =>
  op<{ deps: { ids: IdSource } }>('fixAndPlace')(async (ctx): Promise<Placed<Value>> => {
    const { cwd, plugin, ports, rules, ruleOptions } = run;
    const mark = `be-created-${ctx.deps.ids.randomUUID()}`;
    const marks = markEntries(policy, { plugin, mark, ruleOptions, rules });
    const marked: Run = { ...run, perFile: [...run.perFile, ...marks] };
    const fixed = await attempt(async () => ctx.use(fix(marked)));
    const input: PlacementInput = {
      cwd,
      mark,
      files: [...run.changed].toSorted(),
      borders: policy.borders,
      fail,
    };
    if (fixed.kind !== 'ok') {
      await ctx.use(unmarkFiles(input, ports));
      return panic(causeOf(fixed));
    }
    const placement = await ctx.use(placeAirlocks(input, ports));
    const applied = fixed.value.applied.filter((draft) => run.changed.has(draft.file));
    const notes = policyNotes(policy, plugin, applied);
    return { ...fixed.value, airlockPlacement: withNotes(placement, notes) };
  });
