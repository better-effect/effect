import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { checkNewIssue } from '../src/effect-checks.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { writes } from './review-kit.ts';

const VENDOR = 'claude';
const DECISION = ['kind:decision', 'stage:decide'];

function issueOf(labels: readonly string[]): Extract<ResultEffect, { kind: 'file-issue' }> {
  return {
    kind: 'file-issue',
    id: 'f1',
    title: 'Decision Q1 for #42: pick the cache',
    bodyFile: 'bodies/0.md',
    labels,
  };
}

function problemOf(body: string, labels: readonly string[] = DECISION): string | undefined {
  return checkNewIssue(issueOf(labels), [], { vendor: 'OpenAI', body });
}

async function filed(body: string, checkAsker: boolean): Promise<readonly string[]> {
  const bench = seedBench({ state: 'plan', effects: [issueOf(DECISION)] });
  await runBench({ ...bench, deps: { ...bench.deps, checkAsker } }, { 'bodies/0.md': body });
  return writes(bench);
}

describe('asker line of a new decision issue: unit tests generated from this BDD description: Given the config key decide.checkAsker, When a result files a decision issue, Then one line with the vendor of the run passes (AKL-01), a missing line, a heading, a list mark, bold text or another vendor is refused with the exact line to write (AKL-02, AKL-03), another issue needs no line (AKL-04), and the effect is written or refused by the key (AKL-05)', () => {
  it('[AKL-01] the vendor of the run on a line of its own passes, in any case, also twice (valid)', () => {
    for (const body of [
      'Q\nAsker-vendor: OpenAI\n',
      'Asker-vendor:\topenai  \r\nText',
      'Asker-vendor: OpenAI\nAsker-vendor: OpenAI\n',
    ]) {
      expect(problemOf(body)).toBeUndefined();
    }
  });

  it('[AKL-02] a missing line and a line that no reader finds are refused with the exact line (invalid)', () => {
    for (const body of [
      '',
      '## Asker-vendor: OpenAI',
      '- Asker-vendor: OpenAI',
      '**Asker-vendor:** OpenAI',
      'Asker-vendor:',
    ]) {
      expect(problemOf(body)).toContain('it holds no such line');
      expect(problemOf(body)).toContain('`Asker-vendor: OpenAI`');
    }
  });

  it('[AKL-03] another vendor and two vendors are refused, and the text names them (invalid)', () => {
    expect(problemOf('Asker-vendor: Z.ai')).toContain('it names Z.ai');
    expect(problemOf('Asker-vendor: OpenAI\nAsker-vendor: Anthropic')).toContain(
      'it names OpenAI, Anthropic',
    );
  });

  it('[AKL-04] an issue that is no decision needs no line, and with no check nothing is refused (exceptional)', () => {
    expect(problemOf('', ['priority:P2'])).toBeUndefined();
    expect(checkNewIssue(issueOf(DECISION), [])).toBeUndefined();
  });

  it('[AKL-05] with the key on the bad issue is not filed, a good one is, and with the key off the bad one is filed (valid, invalid)', async () => {
    const bad = `## Asker-vendor: ${VENDOR}`;
    expect(await filed(bad, true)).not.toContain('fileIssue');
    expect(await filed(`Asker-vendor: ${VENDOR}`, true)).toContain('fileIssue');
    expect(await filed(bad, false)).toContain('fileIssue');
  });
});
