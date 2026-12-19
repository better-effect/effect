import { describe, expect, it } from '@rstest/core';
import { modelOfMessage } from '../agent-director/src/commit-model.ts';
import { mayWork } from '../agent-director/src/eligibility.ts';
import type {
  EligibilitySnapshot,
  SlotWorker,
  VendorPolicy,
} from '../agent-director/src/eligibility.ts';

const VENDORS: Readonly<Record<string, string>> = Object.freeze({
  gpt: 'OpenAI',
  claude: 'Anthropic',
  grok: 'xAI',
});
const POLICY: VendorPolicy = {
  vendorOf: (model) => VENDORS[model.split('-')[0] ?? ''],
  sameVendorReviewers: ['Anthropic'],
  planReviewerOf: () => undefined,
};
const HEAD = 'c'.repeat(40);
const OPUS = 'claude-opus-5-5';
const GPT = 'gpt-6-luna';
const GROK = 'grok-5';

const worker = (id: string, model: string): SlotWorker => ({
  agentId: id,
  model,
  vendor: POLICY.vendorOf(model) ?? model,
});

function snap(workModel: string | undefined): EligibilitySnapshot {
  return {
    labels: [],
    body: '',
    headSha: HEAD,
    issueComments: [
      {
        id: 1,
        createdAt: '2026-12-18T09:00:01Z',
        body: `GREEN READY round=2 worker=octo/mbp/worker-a model=${OPUS} sha=${HEAD}`,
      },
    ],
    pullComments: [],
    reviews: [],
    ...(workModel === undefined ? {} : { workModel }),
  };
}

function level(s: EligibilitySnapshot, model: string): string {
  const answer = mayWork(s, worker('octo/mbp/worker-b', model), 'code-review', POLICY);
  return answer.kind === 'yes' ? (answer.independence ?? 'null') : answer.kind;
}

describe('independence of the code review: unit tests generated from this BDD description: Given a GREEN READY marker by one vendor and a work commit written by another vendor, When a slot is rated for the code review, Then it is cross-vendor only against both vendors', () => {
  it('[IND-01] a slot of the vendor of the newest work commit is not cross-vendor', () => {
    expect(level(snap(GPT), GPT)).toBe('no');
  });

  it('[IND-02] a slot of a third vendor stays cross-vendor', () => {
    expect(level(snap(GPT), GROK)).toBe('cross-vendor');
  });

  it('[IND-03] with no work model the marker model alone decides, as before', () => {
    expect(level(snap(undefined), GPT)).toBe('cross-vendor');
  });

  it('[IND-04] a work model with no vendor is ignored', () => {
    expect(level(snap('mystery-1'), GPT)).toBe('cross-vendor');
  });

  it('[IND-05] a work commit of the marker vendor changes nothing', () => {
    expect(level(snap(OPUS), GPT)).toBe('cross-vendor');
  });

  it('[IND-06] an Anthropic slot on a GPT work commit under an Anthropic marker is same-vendor', () => {
    expect(level(snap(GPT), 'claude-sonnet-5-5')).toBe('same-vendor');
  });
});

describe('modelOfMessage: unit tests generated from this BDD description: Given a commit message, When the model of its author is read, Then a Model trailer wins, a co-author name becomes a model id and anything else is unknown', () => {
  it('[IND-07] a Model trailer is the model', () => {
    expect(modelOfMessage('fix\n\nModel: GPT-6-Luna\n')).toBe('gpt-6-luna');
  });

  it('[IND-08] a co-author name becomes a lower-case hyphen id', () => {
    expect(modelOfMessage('fix\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>')).toBe(
      'claude-sonnet-5.5',
    );
  });

  it('[IND-09] a message with no trailer has no model', () => {
    expect(modelOfMessage('fix: only a subject')).toBeUndefined();
  });

  it('[IND-10] the trailer wins over a co-author line', () => {
    expect(modelOfMessage('x\n\nCo-Authored-By: Someone <a@b.c>\nModel: grok-5')).toBe('grok-5');
  });
});
