import { describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { ResultEffect, ResultFile, ReleaseReason } from '@better-effect/zf-model';
import { StateError, SCHEMA_KEYWORDS } from '@better-effect/zf-model';
import type { RunFolderPort } from '@better-effect/zf-ports';
import { checkResult, problemsText, readResult, RELEASE_PAIRS } from '../src/result.ts';
import type { ResultContext } from '../src/result.ts';
import { BODY_MAX } from '../src/result-files.ts';
import type { FileFact } from '../src/result-files.ts';
import { RESULT_SCHEMA } from '../src/result-schema.ts';
import { fakeFiles, SAMPLE_RUN, SAMPLE_RUN_DIR, sampleResult } from '@better-effect/zf-testkit';

const DIR = SAMPLE_RUN_DIR;
const GREEN_KINDS = ['push', 'comment', 'swap-state-label', 'add-label', 'file-issue'] as const;

function okFact(size = 100): FileFact {
  return { kind: 'ok', size };
}

function contextOf(patch: Partial<ResultContext> = {}, size = 100): ResultContext {
  const facts = new Map<string, FileFact>();
  for (const name of ['bodies/0.md', 'bodies/1.md', 'bodies/2.md']) {
    facts.set(`${DIR}/${name}`, okFact(size));
  }
  return {
    runId: SAMPLE_RUN,
    state: 'green',
    issue: 3562,
    vendor: 'claude',
    runDir: DIR,
    allowed: GREEN_KINDS,
    done: [],
    pickPosted: false,
    facts,
    ...patch,
  };
}

function bareOf(ctx: ResultContext): Omit<ResultContext, 'facts'> {
  return {
    runId: ctx.runId,
    state: ctx.state,
    issue: ctx.issue,
    vendor: ctx.vendor,
    runDir: ctx.runDir,
    allowed: ctx.allowed,
    done: ctx.done,
    pickPosted: ctx.pickPosted,
  };
}

function comment(marker: string, file = 'bodies/0.md'): ResultEffect {
  return { kind: 'comment', on: 'issue', marker, bodyFile: file };
}

type Patch = Partial<Omit<ResultFile, 'releaseReason'>> & {
  readonly releaseReason?: ReleaseReason | null;
};

function resultOf(patch: Patch = {}): ResultFile {
  const { releaseReason, ...rest } = patch;
  const base = sampleResult({
    outcome: 'handed-off',
    effects: [{ kind: 'push' }, comment('implementation-ready')],
    ...rest,
  });
  return {
    version: 1,
    runId: base.runId,
    outcome: base.outcome,
    step: base.step,
    summary: base.summary,
    effects: base.effects,
    trace: base.trace,
    ...(releaseReason === null ? {} : { releaseReason: releaseReason ?? 'handoff' }),
    ...(base.cause === undefined ? {} : { cause: base.cause }),
    ...(base.expectedRedFailures === undefined
      ? {}
      : { expectedRedFailures: base.expectedRedFailures }),
    ...(base.requests === undefined ? {} : { requests: base.requests }),
  };
}

function collectNamed(value: unknown, words: Set<string>): void {
  for (const inner of Object.values(isRecord(value) ? value : {})) collect(inner, words);
}

function collect(value: unknown, words: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collect(item, words);
    return;
  }
  for (const [key, item] of Object.entries(isRecord(value) ? value : {})) {
    if (key === 'properties' || key === '$defs') {
      collectNamed(item, words);
      continue;
    }
    words.add(key);
    collect(item, words);
  }
}

function keywordsOf(schema: unknown): ReadonlySet<string> {
  const words = new Set<string>();
  collect(schema, words);
  return words;
}

function pathsOf(problems: readonly { readonly path: string }[]): readonly string[] {
  return problems.map((problem) => problem.path);
}

async function readWith(
  text: string | undefined,
  state: ResultContext['state'] = 'green',
  extra: Readonly<Record<string, string>> = {},
) {
  const files = fakeFiles();
  if (text !== undefined) await run(files.runs.write(DIR, 'result.json', text));
  for (const [name, body] of Object.entries(extra)) await run(files.runs.write(DIR, name, body));
  return run(readResult(files.runs, bareOf(contextOf({ state }))));
}

describe('result: unit tests generated from this BDD description: Given the result file of a run and the context of its work order, When it is read and checked, Then a good file is accepted, each problem is named by its JSON pointer, and a missing or unreadable file is told apart', () => {
  it('[RES-01] a green result with push, a ready marker and the right pair is accepted', async () => {
    const text = JSON.stringify(resultOf());
    const read = await readWith(text, 'green', { 'bodies/0.md': 'GREEN READY round=1' });
    expect(read).toMatchObject({ kind: 'ok', value: { kind: 'ok' } });
  });

  it('[RES-01B] a needs-input result that leaves out the effects list is read as one with no effects, while a handed-off result without it is refused with the name of the property, and a result with no outcome is not changed (valid, invalid, exceptional)', async () => {
    const { effects: dropped, ...bare } = resultOf({
      outcome: 'needs-input',
      releaseReason: null,
      effects: [],
      requests: [{ kind: 'issue', number: 3562 }],
    });
    expect(dropped).toStrictEqual([]);
    const asked = await readWith(JSON.stringify(bare));
    expect(asked).toMatchObject({ kind: 'ok', value: { kind: 'ok', result: { effects: [] } } });
    const { effects: gone, ...handed } = resultOf();
    expect(gone.length).toBeGreaterThan(0);
    const refused = await readWith(JSON.stringify(handed));
    expect(refused).toMatchObject({
      kind: 'ok',
      value: {
        kind: 'invalid',
        problems: [{ path: '', message: 'missing required property effects' }],
      },
    });
    const empty = await readWith('{}');
    expect(empty).toMatchObject({ kind: 'ok', value: { kind: 'invalid' } });
  });

  it('[RES-02] the first decide result holds the pick and the own picked-by label only', () => {
    const result = resultOf({
      outcome: 'needs-input',
      releaseReason: null,
      effects: [comment('pick'), { kind: 'add-label', label: 'picked-by:claude' }],
      requests: [{ kind: 'issue', number: 3562 }],
    });
    const problems = checkResult(result, contextOf({ state: 'decide', allowed: ['comment'] }));
    expect(problems).toStrictEqual([]);
  });

  it('[RES-03] paused with no effects and no release reason is accepted', () => {
    const result = resultOf({ outcome: 'paused', releaseReason: null, effects: [] });
    expect(checkResult(result, contextOf())).toStrictEqual([]);
  });

  it('[RES-04] a body of 65536 bytes is accepted and one byte more is not', () => {
    const result = resultOf();
    expect(checkResult(result, contextOf({}, BODY_MAX))).toStrictEqual([]);
    expect(pathsOf(checkResult(result, contextOf({}, BODY_MAX + 1)))).toStrictEqual([
      '/effects/1/bodyFile',
    ]);
  });

  it('[RES-05] the checker knows every keyword of the schema and add-label matches one branch', () => {
    const keywords = keywordsOf(RESULT_SCHEMA);
    expect([...keywords].filter((word) => !SCHEMA_KEYWORDS.includes(word))).toStrictEqual([]);
    const result = resultOf({ effects: [{ kind: 'add-label', label: 'wait:owner' }] });
    expect(checkResult(result, contextOf())).toStrictEqual([]);
  });

  it('[RES-06] another run id is a problem at /runId', () => {
    const problems = checkResult(resultOf({ runId: 'x@1' }), contextOf());
    expect(pathsOf(problems)).toStrictEqual(['/runId']);
  });

  it('[RES-07] completed with the reason handoff is a problem', () => {
    const problems = checkResult(
      resultOf({ outcome: 'completed', releaseReason: 'handoff' }),
      contextOf(),
    );
    expect(pathsOf(problems)).toStrictEqual(['/releaseReason']);
    expect(RELEASE_PAIRS.completed).toStrictEqual(['done']);
  });

  it('[RES-08] failed with no reason and no cause names both', () => {
    const problems = checkResult(
      resultOf({ outcome: 'failed', releaseReason: null, effects: [] }),
      contextOf(),
    );
    expect(pathsOf(problems)).toStrictEqual(['/releaseReason', '/cause']);
  });

  it('[RES-09] a body file that climbs out by ../ is outside the run folder', () => {
    const result = resultOf({ effects: [comment('implementation-ready', '../x.md')] });
    const problems = checkResult(result, contextOf());
    expect(problems[0]?.message).toBe('../x.md is outside the run folder');
  });

  it('[RES-10] a body file that is a link is refused (invalid)', () => {
    const facts = new Map<string, FileFact>([
      [`${DIR}/bodies/0.md`, { kind: 'refused', why: 'link' }],
    ]);
    const problems = checkResult(resultOf(), contextOf({ facts }));
    expect(problems[0]?.message).toBe(
      'bodies/0.md is a link: write a regular file in the run folder',
    );
  });

  it('[RES-11] an empty body is refused', () => {
    expect(pathsOf(checkResult(resultOf(), contextOf({}, 0)))).toStrictEqual([
      '/effects/1/bodyFile',
    ]);
  });

  it('[RES-12] an effect kind outside the state list is refused', () => {
    const result = resultOf({ effects: [{ kind: 'queue-pr' }] });
    expect(pathsOf(checkResult(result, contextOf()))).toStrictEqual(['/effects/0/kind']);
  });

  it('[RES-13] requests with completed are refused', () => {
    const result = resultOf({
      outcome: 'completed',
      releaseReason: 'done',
      effects: [],
      requests: [{ kind: 'issue', number: 1 }],
    });
    expect(pathsOf(checkResult(result, contextOf()))).toStrictEqual(['/requests']);
  });

  it('[RES-14] needs-input with effects in green is refused', () => {
    const result = resultOf({
      outcome: 'needs-input',
      releaseReason: null,
      requests: [{ kind: 'issue', number: 1 }],
    });
    expect(pathsOf(checkResult(result, contextOf()))).toStrictEqual(['/effects']);
  });

  it('[RES-15] a first decide result with a third effect or a foreign vendor label is refused', () => {
    const base = {
      outcome: 'needs-input',
      releaseReason: null,
      requests: [{ kind: 'issue', number: 3562 }],
    } as const;
    const context = contextOf({ state: 'decide', allowed: ['comment', 'add-label'] });
    const third = resultOf({
      ...base,
      effects: [
        comment('pick'),
        { kind: 'add-label', label: 'picked-by:claude' },
        { kind: 'add-label', label: 'wait:owner' },
      ],
    });
    const foreign = resultOf({
      ...base,
      effects: [comment('pick'), { kind: 'add-label', label: 'picked-by:codex' }],
    });
    expect(pathsOf(checkResult(third, context))).toStrictEqual(['/effects']);
    expect(pathsOf(checkResult(foreign, context))).toStrictEqual(['/effects']);
  });

  it('[RES-16] an unknown top field is a schema problem', async () => {
    const read = await readWith(JSON.stringify({ ...resultOf(), extra: 1 }));
    expect(read).toMatchObject({
      kind: 'ok',
      value: { kind: 'invalid', problems: [{ path: '/extra', message: 'unknown property' }] },
    });
  });

  it('[RES-17] a summary of 501 characters is a schema problem', async () => {
    const read = await readWith(JSON.stringify(resultOf({ summary: 'x'.repeat(501) })));
    expect(read).toMatchObject({ value: { kind: 'invalid', problems: [{ path: '/summary' }] } });
  });

  it('[RES-18] 31 effects are a schema problem', async () => {
    const effects = Array.from({ length: 31 }, () => ({ kind: 'push' }));
    const read = await readWith(JSON.stringify({ ...resultOf(), effects }));
    expect(read).toMatchObject({ value: { kind: 'invalid', problems: [{ path: '/effects' }] } });
  });

  it('[RES-19] an unknown or later fromEffect is refused', () => {
    const later = resultOf({
      effects: [
        { kind: 'add-label', label: 'x', issue: { fromEffect: 'f1' } },
        {
          kind: 'file-issue',
          id: 'f1',
          title: 't',
          bodyFile: 'bodies/0.md',
          labels: [],
        },
      ],
    });
    const problems = checkResult(later, contextOf());
    expect(problems.map((problem) => problem.message)).toStrictEqual([
      'fromEffect f1 names no earlier file-issue',
    ]);
  });

  it('[RES-20] a changed prefix of done effects is refused', () => {
    const done: readonly ResultEffect[] = [{ kind: 'push' }, comment('implementation-ready')];
    const result = resultOf({
      effects: [{ kind: 'push' }, comment('implementation-ready', 'bodies/1.md')],
    });
    const problems = checkResult(result, contextOf({ done }));
    expect(pathsOf(problems)).toStrictEqual(['/effects/1']);
    expect(problems[0]?.message).toBe(
      'effect 1 is already done: keep effects 0..1 unchanged. The file `result-accepted.json` in the run folder holds them',
    );
  });

  it('[RES-21] expectedRedFailures in green is refused', () => {
    const problems = checkResult(resultOf({ expectedRedFailures: true }), contextOf());
    expect(pathsOf(problems)).toStrictEqual(['/expectedRedFailures']);
    expect(
      checkResult(resultOf({ expectedRedFailures: true }), contextOf({ state: 'red' })),
    ).toStrictEqual([]);
  });

  it('[RES-21B] expectedRedFailures false or absent outside red is accepted and true stays a problem in every other state (valid, invalid)', () => {
    expect(checkResult(resultOf({ expectedRedFailures: false }), contextOf())).toStrictEqual([]);
    expect(checkResult(resultOf({}), contextOf())).toStrictEqual([]);
    expect(
      checkResult(resultOf({ expectedRedFailures: false }), contextOf({ state: 'red' })),
    ).toStrictEqual([]);
    const refused = checkResult(
      resultOf({ expectedRedFailures: true }),
      contextOf({ state: 'plan' }),
    );
    expect(refused).toStrictEqual([
      { path: '/expectedRedFailures', message: 'only a red run can expect failures' },
    ]);
  });

  it('[RES-22] no file is missing', async () => {
    expect(await readWith(undefined)).toStrictEqual({ kind: 'ok', value: { kind: 'missing' } });
  });

  it('[RES-23] a file that is not JSON is one problem at the empty pointer', async () => {
    const read = await readWith('{ nope');
    expect(read).toMatchObject({
      value: { kind: 'invalid', problems: [{ path: '', message: 'the file is not valid JSON' }] },
    });
  });

  it('[RES-24] only a result.json.tmp is missing', async () => {
    const files = fakeFiles();
    await run(files.runs.write(DIR, 'result.json.tmp', '{}'));
    expect(await run(readResult(files.runs, bareOf(contextOf())))).toStrictEqual({
      kind: 'ok',
      value: { kind: 'missing' },
    });
  });

  it('[RES-25] a read that fails is a StateError', async () => {
    const broken: RunFolderPort = {
      ...fakeFiles().runs,
      readSafe: () => async () =>
        Promise.resolve(
          err(new StateError({ message: 'disk', file: 'result.json', problems: [] })),
        ),
    };
    const result = await run(readResult(broken, bareOf(contextOf())));
    expect(result.kind).toBe('failure');
  });

  it('[RES-25B] a swap with the stage: prefix on from or to is a problem that names the plain stage (invalid)', () => {
    const swap: ResultEffect = {
      kind: 'swap-state-label',
      from: 'stage:plan-review',
      to: 'stage:plan',
      row: 'plan-changes',
    };
    const ctx = contextOf();
    const problems = checkResult(
      resultOf({ effects: [comment('verdict-changes-requested'), swap] }),
      ctx,
    );
    expect(problems.map((problem) => problem.path)).toStrictEqual([
      '/effects/1/from',
      '/effects/1/to',
    ]);
    expect(problems[0]?.message).toBe(
      'from is the name of the stage without the stage: prefix, for example plan-review',
    );
    const plain = checkResult(
      resultOf({
        effects: [
          comment('verdict-changes-requested'),
          { ...swap, from: 'plan-review', to: 'plan' },
        ],
      }),
      ctx,
    );
    expect(plain).toStrictEqual([]);
  });

  it('[RES-27] remove-dependency is refused with the text of the job route in every state (invalid)', () => {
    const effect: ResultEffect = { kind: 'remove-dependency', blocker: 12 };
    const problems = checkResult(resultOf({ effects: [effect] }), contextOf());
    expect(problems).toStrictEqual([
      {
        path: '/effects/0/kind',
        message:
          'remove-dependency is a job action: name the blocker in the body of a question comment',
      },
    ]);
  });

  it('[RES-26] the problem text names each pointer and the round', () => {
    expect(
      problemsText(
        [
          { path: '/runId', message: 'must be a' },
          { path: '/effects/1/bodyFile', message: 'b does not exist' },
        ],
        2,
      ),
    ).toBe(
      'Your result file has 2 problems (result round 2 of 5). Fix each one and write result.json again:\n- /runId: must be a\n- /effects/1/bodyFile: b does not exist',
    );
  });
});
