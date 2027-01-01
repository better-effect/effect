import type { Op } from '@better-effect/kernel';
import { mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import { isNonNegativeSafeInteger, isString } from '@better-effect/kernel/guards';
import { recordOfJSON } from '@better-effect/tools-io';
import type { RunFolderPort } from '@better-effect/zf-ports';
import { migrationFailure, mutate, position, preview } from './migration-github.ts';
import type { Edit } from './migration-github.ts';
import { stringList } from './migration-plan.ts';
import type { MigrationPolicy, MigrationRow } from './migration-plan.ts';
import type { ContributeExit } from './exit-report.ts';
import { toExit } from './main-wiring.ts';

interface Journal {
  readonly dir: string;
  readonly live: ReadonlySet<string>;
  readonly files: RunFolderPort;
  readonly policy: MigrationPolicy;
  readonly out: (line: string) => void;
}

interface Progress {
  readonly applied: number;
  readonly pending: boolean;
  readonly undo: boolean;
}

const PLAN = 'changes.ndjson';
const CURSOR = 'progress.json';

function bindResolutions(j: Journal) {
  return op<{ errors: ContributeExit }>('migration-resolutions')(async (ctx) => {
    if (j.policy.resolutions === undefined) return;
    const name = 'resolved.md';
    const old = await ctx.use(mapError(j.files.read(j.dir, name), toExit));
    const text = [...j.policy.resolutions]
      .map(
        ([id, row]) =>
          `- #${String(id)} ${row.fingerprint} ${row.labels.join(' ')} | ${row.reason}`,
      )
      .join('\n');
    if (old === undefined) await ctx.use(mapError(j.files.write(j.dir, name, text), toExit));
    else if (old !== text)
      return ctx.fail(
        migrationFailure('Reviewed resolutions changed. Use a new name for a separate migration.'),
      );
  });
}

function editsOf(row: MigrationRow): Edit[] {
  const labels = new Set(row.before);
  const added = new Set(row.add);
  return [...row.add, ...row.remove].map((label) => {
    const before = [...labels].toSorted();
    const add = added.has(label);
    if (add) labels.add(label);
    else labels.delete(label);
    return { row, label, add, before, after: [...labels].toSorted() };
  });
}

function rowOf(text: string): MigrationRow | undefined {
  const row = recordOfJSON(text);
  if (!row) return undefined;
  const { number, evidence, before, add, remove } = row;
  if (!isNonNegativeSafeInteger(number) || number === 0 || !isString(evidence)) return undefined;
  if (!stringList(before) || !stringList(add) || !stringList(remove)) return undefined;
  return { number, evidence, before, add, remove };
}

function permitted(j: Journal, row: MigrationRow, undo: boolean): boolean {
  const names = new Set(j.policy.catalog.map((label) => label.name));
  return (
    row.add.every(
      (name) =>
        (undo || names.has(name)) &&
        /^(?:scope|type|from):|^priority:P[23]$/u.test(name) &&
        !row.before.includes(name),
    ) &&
    row.remove.every(
      (name) =>
        (undo
          ? /^(?:scope:(?:repo|tools|docs|plan|guide)|priority:P2)$/u.test(name)
          : j.policy.replacements.includes(name)) && row.before.includes(name),
    )
  );
}

function progressOf(text: string | undefined): Progress | undefined {
  if (text === undefined) return { applied: 0, pending: false, undo: false };
  const row = recordOfJSON(text);
  if (!row) return undefined;
  const { applied, pending, undo } = row;
  if (
    !isNonNegativeSafeInteger(applied) ||
    typeof pending !== 'boolean' ||
    typeof undo !== 'boolean'
  )
    return undefined;
  return { applied, pending, undo };
}

function edits(j: Journal, undo: boolean) {
  return op<{ errors: ContributeExit }>('migration-plan')(async (ctx) => {
    const old = await ctx.use(mapError(j.files.read(j.dir, PLAN), toExit));
    if (old === undefined) {
      if (undo || (await ctx.use(mapError(j.files.exists(j.dir, CURSOR), toExit))))
        return ctx.fail(migrationFailure('Missing migration journal'));
      const rows = await ctx.use(preview(j.policy, j.out));
      if (!rows.every((row) => permitted(j, row, false)))
        return ctx.fail(migrationFailure('Unrecognized migration edit. No changes written.'));
      await ctx.use(bindResolutions(j));
      await ctx.use(
        mapError(
          j.files.write(j.dir, PLAN, rows.map((row) => JSON.stringify(row)).join('\n')),
          toExit,
        ),
      );
      return rows.flatMap(editsOf);
    }
    if (!undo) await ctx.use(bindResolutions(j));
    const result: Edit[] = [];
    for (const line of old.split('\n').filter(Boolean)) {
      const row = rowOf(line);
      if (!row || !permitted(j, row, undo))
        return ctx.fail(migrationFailure('Invalid journal or changed migration policy'));
      result.push(...editsOf(row));
    }
    return result;
  });
}

function save(j: Journal, state: Progress) {
  return mapError(j.files.write(j.dir, CURSOR, JSON.stringify(state)), toExit);
}

function advance(j: Journal, edit: Edit, p: Progress) {
  return op<{ errors: ContributeExit }>('migration-step')(async (ctx) => {
    const target = p.undo ? 'before' : 'after';
    const current = await ctx.use(position(j.policy, edit, !p.undo));
    if (current === target && !p.pending)
      return ctx.fail(
        migrationFailure('Unjournaled change. Reconcile this issue before resuming.'),
      );
    if (current !== target) {
      if (p.undo && !edit.add && !j.live.has(edit.label))
        return ctx.fail(
          migrationFailure(
            `Restore the missing repository label ${edit.label} before resuming undo`,
          ),
        );
      await ctx.use(save(j, { ...p, pending: true }));
      await ctx.use(mutate(j.policy.repository, edit, p.undo));
      if ((await ctx.use(position(j.policy, edit))) !== target)
        return ctx.fail(migrationFailure('Label write was not confirmed'));
    }
    const next = { ...p, applied: p.applied + (p.undo ? -1 : 1), pending: false };
    await ctx.use(save(j, next));
    return next;
  });
}

function reversing(j: Journal, steps: readonly Edit[], progress: Progress) {
  return op<{ errors: ContributeExit }>('migration-reverse')(async (ctx) => {
    const step = steps[progress.applied];
    const landed =
      progress.pending &&
      step !== undefined &&
      (await ctx.use(position(j.policy, step))) === 'after';
    const next = { applied: progress.applied + Number(landed), pending: false, undo: true };
    await ctx.use(save(j, next));
    return next;
  });
}

export function replayMigration(j: Journal, undo: boolean): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('migration-replay')(async (ctx) => {
    const steps = await ctx.use(edits(j, undo));
    const saved = await ctx.use(mapError(j.files.read(j.dir, CURSOR), toExit));
    let state = progressOf(saved);
    if (!state || state.applied > steps.length || (state.undo && !undo))
      return ctx.fail(migrationFailure('Incompatible migration progress. Check the journal.'));
    if (undo && !state.undo) state = await ctx.use(reversing(j, steps, state));
    const target = undo ? 0 : steps.length;
    while (state.applied !== target) {
      const step: Edit | undefined = steps[state.applied - Number(undo)];
      if (!step) return ctx.fail(migrationFailure('Missing migration step'));
      state = await ctx.use(advance(j, step, state));
    }
    j.out(`Migration complete. ${String(state.applied)} label edits applied. Journal in ${j.dir}`);
    return 0;
  });
}
