import { createHash } from 'node:crypto';
import { ok } from '@better-effect/kernel';
import { polishJob } from '../src/job.ts';
import { world, threeNotes } from './support/world.ts';
import { describe, it, expect } from '@rstest/core';
import { recommendations } from '../src/learning.ts';
import { comment } from './support/notes.ts';

describe('polish learning handoff', () => {
  const since = '2026-12-01T00:00:00Z';
  const until = '2026-12-02T00:00:00Z';
  const revision = 'a'.repeat(64);
  const key = 'b'.repeat(64);
  const span = `${revision} ${since} ${until} ${key}`;
  const start = comment(`LEARNING WINDOW ${span}\nThreads 3 4`, { id: 100 });
  const proof = comment('LEARNING COMPARISON case\nOutcome: improved\nSource: example', { id: 99 });
  const hash = createHash('sha256').update(JSON.stringify(proof.body)).digest('hex');
  const report = comment(
    `LEARNING REPORT ${key}\nEvidence: independent comparisons\nComparison: ${proof.url}\nRecommend: clarify the question`,
    { id: 101 },
  );
  const published = createHash('sha256').update(JSON.stringify(report.body)).digest('hex');
  const end = comment(
    `LEARNING COVERAGE ${span} report=101\nReport: ${published}\nComparison: ${proof.url} ${hash}`,
    {
      id: 102,
    },
  );
  const receipt = comment(`POLISH LEARNING ${key} report=101 pr=#44`, { id: 103 });
  const now = Date.parse('2026-12-21T00:00:00Z');
  const read = (...notes: (typeof report)[]) => recommendations(notes, revision, since, now);
  it('retries an interrupted handoff until the exact trusted receipt appears', () => {
    const notes = [end, report, start, proof];
    expect(read(...notes)).toHaveLength(1);
    expect(read(...notes)[0]).toHaveProperty('kind', 'note');
    expect(JSON.stringify(read(...notes))).toContain(report.url);
    expect(read(...notes, { ...receipt, trusted: false })).toHaveLength(1);
    expect(read(...notes, { ...receipt, id: 90 })).toHaveLength(1);
    expect(read(...notes, { ...receipt, body: receipt.body.replace('101', '99') })).toHaveLength(1);
    expect(read(...notes, receipt)).toEqual([]);
    expect(
      read(...notes, { ...receipt, body: receipt.body.replace('pr=#44', 'deferred=regression') }),
    ).toEqual([]);
  });
  it('ignores stale wording, incomplete coverage, untrusted reports and quoted examples', () => {
    expect(recommendations([start, report, end, proof], key, since, now)).toEqual([]);
    expect(
      read(start, { ...report, body: report.body.replace('clarify', 'replace') }, end, proof),
    ).toEqual([]);
    expect(read(start, report, end)).toEqual([]);
    expect(read(start, report, end, { ...proof, trusted: false })).toEqual([]);
    expect(read(start, report, end, { ...proof, body: `${proof.body} edited` })).toEqual([]);
    expect(read(start, report, proof)).toEqual([]);
    expect(read(start, { ...report, trusted: false }, end, proof)).toEqual([]);
    expect(
      read(
        start,
        { ...report, body: report.body.replace('Recommend:', '~~~\nRecommend:') },
        end,
        proof,
      ),
    ).toEqual([]);
    expect(
      read(start, { ...report, body: report.body.replace('Evidence:', 'Excluded:') }, end, proof),
    ).toEqual([]);
  });

  it('can send a recommendation alone or beside TRACE without mixing the sources', async () => {
    const options = { since, tracking: 91, prompts: ['plan.md'] };
    const actual = createHash('sha256')
      .update(JSON.stringify([since, options.prompts, ['words']]))
      .digest('hex');
    const notes = [start, report, end, proof].map((c) => ({
      ...c,
      body: c.body.replace(revision, actual),
    }));
    for (const trace of [false, true]) {
      const at = world({
        notes: trace ? threeNotes('tasks/a.md') : [],
        files: ['ai-sdlc/tasks/a.md'],
      });
      const { ports, pass } = at.kit;
      const setup = {
        ...ports.setup,
        config: { ...ports.setup.config, jobOptions: { 'review-learning': options } },
      };
      const result = await polishJob.prepare(
        {
          ...ports,
          setup,
          git: {
            ...ports.git,
            showFile: (ref, path) =>
              path.endsWith('/plan.md')
                ? async () => Promise.resolve(ok('words'))
                : ports.git.showFile(ref, path),
          },
          tracker: {
            ...ports.tracker,
            comments: (n, from) =>
              n === 91 ? async () => Promise.resolve(ok(notes)) : ports.tracker.comments(n, from),
          },
        },
        pass,
      )({});
      const handoff = { kind: 'note' };
      expect(JSON.stringify(result)).toContain(report.url);
      expect(result).toMatchObject({
        kind: 'ok',
        value: {
          kind: 'ask-model',
          inputs: trace ? [{ kind: 'file', name: 'pages.json' }, handoff] : [handoff],
        },
      });
    }
  });

  it('retains the trace plan when the learning tracker is unreachable', async () => {
    const at = world({ notes: threeNotes('tasks/a.md'), files: ['ai-sdlc/tasks/a.md'] });
    at.unreadable.add(91);
    const { ports, pass } = at.kit;
    const setup = {
      ...ports.setup,
      config: {
        ...ports.setup.config,
        jobOptions: { 'review-learning': { since, tracking: 91, prompts: ['plan.md'] } },
      },
    };
    const git = {
      ...ports.git,
      showFile: (ref: string, path: string) =>
        path.endsWith('/plan.md')
          ? async () => Promise.resolve(ok('words'))
          : ports.git.showFile(ref, path),
    };
    const result = await polishJob.prepare({ ...ports, setup, git }, pass)({});
    expect(result).toMatchObject({
      kind: 'ok',
      value: { kind: 'ask-model', inputs: [{ kind: 'file', name: 'pages.json' }] },
    });
    expect(at.kit.stored.value).toMatchObject({ sent: { pages: ['tasks/a.md'] } });
  });
});
