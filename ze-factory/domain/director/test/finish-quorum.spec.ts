import { panic, run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import type { JSONValue, ResultEffect } from '@better-effect/zf-model';
import { mayWork } from '@better-effect/zf-eligibility';
import type { EligibilitySnapshot, VendorPolicy } from '@better-effect/zf-eligibility';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const QUESTION: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'question',
  bodyFile: 'bodies/q.md',
};
const WAIT: ResultEffect = { kind: 'add-label', label: 'wait:owner' };
const QUESTION_TEXT =
  '## Q731: Pick the cache (#3562, PR, P2)\n\nIn plain words:\n- the cache is slow\n\n- `A`: a Map\n- `B`: a WeakMap\n\nQ731 A';

function seedOf(patch: Partial<FinishSeed> = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [QUESTION, WAIT],
    result: { outcome: 'blocked', releaseReason: 'blocked', cause: 'asks' },
    questionsToQuorum: true,
    ...patch,
  };
}

async function started(
  seed: FinishSeed,
  text: string = QUESTION_TEXT,
  bodies: Readonly<Record<string, string>> = {},
): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { 'bodies/q.md': text, ...bodies });
  return bench;
}

const POLICY: VendorPolicy = {
  vendorOf: () => undefined,
  sameVendorReviewers: [],
  planReviewerOf: () => undefined,
};

function methodsOf(bench: FinishBench): readonly string[] {
  return bench.tracker.calls
    .map((call) => call.method)
    .filter((name) => ['fileIssue', 'addDependency', 'addLabel'].includes(name));
}

function bodyOfFiled(bench: FinishBench): string {
  const [filed] = argsOf(bench, 'fileIssue');
  const body = isRecord(filed) ? filed['body'] : undefined;
  return typeof body === 'string' ? body : '';
}

function questionPosted(bench: FinishBench): boolean {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).some((comment) => comment.body.startsWith('## Q'));
}

function decisionSnapshot(body: string): EligibilitySnapshot {
  return {
    labels: [],
    body,
    headSha: undefined,
    issueComments: [],
    pullComments: [],
    reviews: [],
  };
}

function mayPick(body: string, vendor: string): string {
  const worker = { agentId: 'a', model: `${vendor}-1`, vendor };
  return mayWork(decisionSnapshot(body), worker, 'decide', POLICY).kind;
}

function argsOf(bench: FinishBench, method: string): readonly JSONValue[] {
  return bench.tracker.calls.find((call) => call.method === method)?.args ?? [];
}

async function fileText(bench: FinishBench, name: string): Promise<string | undefined> {
  const read = await run(bench.files.runs.readSafe(SAMPLE_RUN_DIR, name, 1_000_000));
  return read.kind === 'ok' && read.value.kind === 'text' ? read.value.text : undefined;
}

function effectKindsOf(text: string | undefined): readonly string[] {
  const parsed: unknown = JSON.parse(text ?? '{"effects":[]}');
  const effects =
    typeof parsed === 'object' && parsed !== null && 'effects' in parsed ? parsed.effects : [];
  return Array.isArray(effects)
    ? effects.map((effect: unknown) =>
        typeof effect === 'object' && effect !== null && 'kind' in effect
          ? String(effect.kind)
          : '?',
      )
    : [];
}

describe('finish quorum intake: unit tests generated from this BDD description: Given a blocked result with a question comment and the owner wait label, When the config key decide.questionsToQuorum is on and the question names no line of the never list, Then the effects written are a decision issue with decided-by:models and a dependency, with no question comment and no wait:owner, and result.json and result-accepted.json hold the rewrite (FQZ-01); the filed body names the asker vendor for the eligibility check (FQZ-02); When the key is off, Then the question and the wait label are written as before (FQZ-03); When the question names a line of the never list, Then they are written as before (FQZ-04); When a restart finds the first rewritten effect done, Then only the next effect is written and the intake finds no problem (FQZ-05); When the question body is a link, Then nothing is rewritten and nothing crashes (FQZ-06)', () => {
  it('[FQZ-01] with the flag on a question becomes a decision issue and a dependency, and the files hold the rewrite (valid)', async () => {
    const bench = await started(seedOf());
    expect(await runFinish(bench)).toMatchObject({ kind: 'finished' });
    expect(methodsOf(bench)).toStrictEqual(['fileIssue', 'addDependency']);
    expect(argsOf(bench, 'fileIssue')).toMatchObject([
      {
        title: 'Decision Q731 for #3562: Pick the cache',
        labels: ['kind:decision', 'stage:decide', 'decided-by:models'],
      },
    ]);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).not.toContain('wait:owner');
    expect(questionPosted(bench)).toBe(false);
    const kinds = ['file-issue', 'add-dependency'];
    expect(effectKindsOf(await fileText(bench, 'result.json'))).toStrictEqual(kinds);
    expect(effectKindsOf(await fileText(bench, 'result-accepted.json'))).toStrictEqual(kinds);
    expect(bench.log.events.some((event) => event.event === 'question-to-quorum')).toBe(true);
  });

  it('[FQZ-02] the filed body gives the run vendor to the eligibility check, once (valid)', async () => {
    const bench = await started(seedOf());
    await runFinish(bench);
    const body = bodyOfFiled(bench);
    expect(body.match(/^Asker-vendor:/gmu)).toHaveLength(1);
    expect(mayPick(body, 'claude')).toBe('no');
    expect(mayPick(body, 'Claude')).toBe('no');
    expect(mayPick(body, 'gpt')).toBe('yes');
    expect(body).toContain('Used by:\n- #3562');
  });

  it('[FQZ-03] with the flag off the question and the wait label are written as before (invalid)', async () => {
    const bench = await started(seedOf({ questionsToQuorum: false }));
    expect(await runFinish(bench)).toMatchObject({ kind: 'finished' });
    expect(methodsOf(bench)).toStrictEqual(['addLabel']);
    expect(questionPosted(bench)).toBe(true);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
    expect(effectKindsOf(await fileText(bench, 'result.json'))).toStrictEqual([
      'comment',
      'add-label',
    ]);
  });

  it('[FQZ-04] a question that names a line of the never list is written as before (invalid)', async () => {
    const bench = await started(seedOf(), `${QUESTION_TEXT}\nNever: person-acts\n`);
    expect(await runFinish(bench)).toMatchObject({ kind: 'finished' });
    expect(methodsOf(bench)).toStrictEqual(['addLabel']);
    expect(questionPosted(bench)).toBe(true);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
  });

  it('[FQZ-05] a restart after the first rewritten effect is done writes the next effect only (exceptional)', async () => {
    const bench = await started(seedOf());
    let crashed = false;
    bench.tracker.before('addDependency', () => {
      crashed = true;
      panic('crash');
    });
    await runFinish(bench);
    expect(crashed).toBe(true);
    expect(bench.tracker.dependenciesOf(SAMPLE_ISSUE)).toStrictEqual([]);
    for (let again = 0; again < 3; again += 1) {
      const end = await runFinish(bench);
      if (end.kind === 'finished') break;
    }
    expect(methodsOf(bench).filter((name) => name === 'fileIssue')).toHaveLength(1);
    expect(bench.tracker.dependenciesOf(SAMPLE_ISSUE)).toHaveLength(1);
    expect(bench.followUps).toStrictEqual([]);
    expect(questionPosted(bench)).toBe(false);
  });

  it('[FQZ-06] a question body that is a link is not rewritten and does not crash the intake (exceptional)', async () => {
    const seed = seedOf({ special: { [`${SAMPLE_RUN_DIR}/bodies/q.md`]: 'link' } });
    const bench = await started(seed);
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join('\n')).toContain('is a link');
    expect(methodsOf(bench)).toStrictEqual([]);
  });
});
