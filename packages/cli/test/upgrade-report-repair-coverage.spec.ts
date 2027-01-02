import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  IMPORTING,
  INDEX,
  INLINE,
  PRESENT,
  TWO_TEMPLATES,
  cleanupCoverageProjects,
  codemodOf,
  draft,
  exists,
  idlePolish,
  project,
  repairNotes,
  repairOf,
  run,
  sitesOf,
  tryPromiseIn,
} from './support/upgrade-repair-coverage.ts';

afterAll(cleanupCoverageProjects);

describe('rule 1: the repair note fires only when repair did nothing at all', () => {
  it('[T-1599d] repair changed files with 0 widening rounds: no note, no clean-type-check wording', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      repair: async () => Promise.resolve(repairOf(0, 0, { changedFiles: ['src/index.ts'] })),
      findings: 3,
    });
    expect(repairNotes(out)).toStrictEqual([]);
    expect(out.notes.join('\n')).not.toContain('type-check was clean');
    expect(out.notes.join('\n')).not.toContain('no repair applicable');
  });

  it('[T-1599d] repair rewrote UnknownFailure sites with 0 widening rounds: no note', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      repair: async () =>
        Promise.resolve(
          repairOf(0, 0, { unknownFailureSites: [{ file: 'src/index.ts', line: 2 }] }),
        ),
      findings: 3,
    });
    expect(repairNotes(out)).toStrictEqual([]);
    expect(out.notes.join('\n')).not.toContain('type-check was clean');
  });

  it('[T-1599d] type errors and check findings both left with 0 rounds: one repair line, errors wording', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      repair: async () => Promise.resolve(repairOf(0, 2)),
      findings: 3,
    });
    const notes = repairNotes(out);
    expect(notes).toHaveLength(1);
    const [note = ''] = notes;
    expect(note).toContain('2 type errors remain');
    expect(note).toContain('no repair applicable');
    expect(note).not.toContain('type-check was clean');
    expect(note).not.toContain('check findings');
  });

  it('[PL-11] [T-1599d] [regression] polish ran and findings remain: the note says "after the polish loop"', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 3,
      polish: idlePolish(),
    });
    const [note = ''] = repairNotes(out);
    expect(note).toContain('3 check findings left after the polish loop');
    expect(note).not.toContain('for the polish loop');
  });

  it('[T-1599d] polish did not run and findings remain: the note says "for the polish loop or by hand"', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 3,
    });
    const [note = ''] = repairNotes(out);
    expect(note).toContain('3 check findings left for the polish loop or by hand');
  });
});

describe('rule 2: the Generated section follows what this run generated', () => {
  it('[T-1599d] a module left by an earlier run and not imported now is not listed', async () => {
    const out = await run(
      await project({ 'src/index.ts': INLINE, 'airlocks/unknown.ts': PRESENT }),
      { codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')) },
    );
    expect(out.report.generated.airlocks).toStrictEqual([]);
    expect(sitesOf(out).map((s) => s.to.kind)).toStrictEqual(['better-effect', 'better-effect']);
    expect(out.report.summary.byTarget['generated']).toBe(0);
    expect(out.markdown).toContain('Airlocks: -');
  });

  it('[T-1599d] two files, one inline and one importing the module: every tryPromise site is generated (project-level limit)', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE, 'src/other.ts': IMPORTING }), {
      codemod: codemodOf(
        ['src/index.ts', 'src/other.ts'],
        [...tryPromiseIn('src/index.ts'), ...tryPromiseIn('src/other.ts')],
      ),
    });
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(sitesOf(out).map((s) => s.to.kind)).toStrictEqual([
      'generated',
      'generated',
      'generated',
      'generated',
    ]);
    expect(out.report.summary.byTarget['generated']).toBe(4);
  });

  it('[T-1599d] two templates imported and a third not: only the imported two are listed and counted', async () => {
    const out = await run(await project({ 'src/index.ts': TWO_TEMPLATES }), {
      codemod: codemodOf(INDEX, [
        draft('src/index.ts', 3, 'Effect.tryPromise', 'migrate-promise-interop'),
        draft('src/index.ts', 4, 'Effect.flip', 'migrate-combinators'),
        draft('src/index.ts', 5, 'Logger.make', 'migrate-logging'),
      ]),
    });
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(out.report.generated.helpers).toStrictEqual(['src/migrated/flip.ts']);
    expect(out.report.generated.policies).toBe('src/policies.ts');
    expect(await exists(out.dir, 'src/migrated/log.ts')).toBe(false);
    const byKey = new Map(sitesOf(out).map((s) => [s.from.module, s.to]));
    expect(byKey.get('Effect.tryPromise')).toMatchObject({
      kind: 'generated',
      module: 'airlocks/unknown.ts',
    });
    expect(byKey.get('Effect.flip')).toMatchObject({
      kind: 'generated',
      module: 'src/migrated/flip.ts',
    });
    expect(byKey.get('Logger.make')?.kind).not.toBe('generated');
    expect(out.report.summary.byTarget['generated']).toBe(2);
  });

  it('[T-1599d] repair inserts the UnknownFailure import after generate: the module is written, listed and counted', async () => {
    const dir = await project({ 'src/index.ts': INLINE });
    const out = await run(dir, {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      repair: async () => {
        await writeFile(join(dir, 'src/index.ts'), IMPORTING, 'utf8');
        return repairOf(0, 0, {
          changedFiles: ['src/index.ts'],
          unknownFailureSites: [{ file: 'src/index.ts', line: 2 }],
        });
      },
    });
    expect(await exists(dir, 'airlocks/unknown.ts')).toBe(true);
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(sitesOf(out).map((s) => s.to.kind)).toStrictEqual(['generated', 'generated']);
    expect(out.report.summary.byTarget['generated']).toBe(2);
    expect(out.markdown).toContain('Airlocks: airlocks/unknown.ts');
  });

  it('[T-1599d] a custom reportDir gives the same counts and note', async () => {
    const dir = await project({ 'src/index.ts': IMPORTING });
    const out = await run(dir, {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 3,
      reportDir: 'out/migration',
    });
    expect(await exists(dir, 'out/migration/report.json')).toBe(true);
    expect(await exists(dir, 'be-migration')).toBe(false);
    expect(out.report.summary.byTarget['generated']).toBe(2);
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(repairNotes(out)).toHaveLength(1);
  });
});

describe('rule 3: the note reaches the reports', () => {
  it('[T-1599d] report.md and report.json carry the repair note when it fires', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 3,
    });
    const [note = ''] = repairNotes(out);
    expect(note).not.toBe('');
    expect(out.markdown).toContain(note);
    expect(out.report.repairNote).toBe(note);
  });

  it('[T-1599d] neither report mentions repair when no note fires', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 0,
    });
    expect(repairNotes(out)).toStrictEqual([]);
    expect('repairNote' in out.report).toBe(false);
    expect(out.markdown).not.toContain('repair: 0 rounds');
  });
});
