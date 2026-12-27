import { describe, expect, it } from '@rstest/core';
import {
  askerWorkersOf,
  countedPicks,
  decideRefusal,
  pickFieldsOf,
  topFamilyOf,
  topModelsOf,
} from '../src/index.ts';
import type { DecideQuestion, DecideWorker, VendorRule } from '../src/index.ts';
import { decideRank } from '../src/decide-rule.ts';

const RULES: readonly VendorRule[] = [
  { prefix: 'gpt-', vendor: 'OpenAI' },
  { prefix: 'claude-', vendor: 'Anthropic' },
  { prefix: 'grok-', vendor: 'xAI' },
];
const TOP = ['opus', 'fable', 'astra'];
const OPUS = 'claude-opus-5-6';
const FABLE = 'claude-fable-5-2';
const ASTRA = 'gpt-6.3-astra';
const LUNA = 'gpt-6-luna';
const GROK = 'grok-4.7';
const STAMP = '20261225T090000Z';
const ASKED = 'The question.\nAsker-vendor: Anthropic\nAsker-worker: octo/mbp/w-1\n';
const ASKED_OLD = 'The question.\nAsker-vendor: Anthropic\n';

const VENDOR_OF: Readonly<Record<string, string>> = Object.freeze({
  gpt: 'OpenAI',
  claude: 'Anthropic',
  grok: 'xAI',
});

function vendorOfModel(model: string): string {
  return VENDOR_OF[model.split('-')[0] ?? ''] ?? model;
}

function worker(n: number, model: string): DecideWorker {
  return { id: `octo/mbp/w-${String(n)}`, model, vendor: vendorOfModel(model) };
}

function pickOf(n: number, model: string, option = 'a-way'): string {
  return `PICK option=${option} vendor=${vendorOfModel(model)} model=${model} run=octo/mbp/w-${String(n)}@${STAMP} order=a-way,b-way confidence=high: the reason`;
}

function question(body: string, picks: readonly string[] = []): DecideQuestion {
  return {
    body,
    picks: picks.flatMap((text) => pickFieldsOf(text) ?? []),
    rules: RULES,
    topModels: TOP,
  };
}

function why(q: DecideQuestion, who: DecideWorker): string {
  return decideRefusal(q, who) ?? 'yes';
}

describe('decide rule of the top models: unit tests generated from this BDD description: Given the body of a decision issue, its pick markers and the families of the top models, When a worker asks for the line, Then only a top model that asked no part of the question, that holds no pick on the issue, may pick while fewer than two picks count; When the picks are counted, Then two worker ids make the quorum, also with one vendor or one family, a second pick of one worker id is void, and an older pick that the vendor rule counted still counts (DR-01 to DR-16)', () => {
  it('[DR-01] a top model of the vendor of the asker may pick when the body names the worker of the asker (valid)', () => {
    for (const model of [OPUS, FABLE, ASTRA]) {
      expect(why(question(ASKED), worker(2, model))).toBe('yes');
    }
  });

  it('[DR-02] the asker is a top model and wants its own question: refused by its worker id, also with another model later (invalid)', () => {
    expect(why(question(ASKED), worker(1, OPUS))).toBe('worker asked the question');
    expect(why(question(ASKED), worker(1, ASTRA))).toBe('worker asked the question');
  });

  it('[DR-03] each contributor of the question is refused: a second line, and the run that the runner filed it from (invalid)', () => {
    const body = `${ASKED}Asker-worker: octo/mbp/w-3\nFiled by the agent-director from the question of run octo/mbp/w-4@${STAMP}.\n`;
    expect(askerWorkersOf(body)).toStrictEqual(['octo/mbp/w-1', 'octo/mbp/w-3', 'octo/mbp/w-4']);
    for (const n of [1, 3, 4]) {
      expect(why(question(body), worker(n, OPUS))).toBe('worker asked the question');
    }
    expect(why(question(body), worker(5, OPUS))).toBe('yes');
  });

  it('[DR-04] a model that is no top model is refused before every other check (invalid)', () => {
    for (const model of [LUNA, GROK, 'claude-sonnet-5-6', 'claude-haiku-5-5', '']) {
      expect(why(question(ASKED), worker(2, model))).toBe('not a top model');
      expect(why(question('no asker'), worker(2, model))).toBe('not a top model');
    }
  });

  it('[DR-05] an old body with the vendor only: the other vendors may pick, the vendor of the asker may not (exceptional)', () => {
    expect(why(question(ASKED_OLD), worker(2, ASTRA))).toBe('yes');
    expect(why(question(ASKED_OLD), worker(2, OPUS))).toBe('asker vendor, asker worker unknown');
  });

  it('[DR-06] an asker that no line names, or that two lines name with two vendors, refuses every model (exceptional)', () => {
    for (const body of ['', 'Asker-vendor: Nobody', `${ASKED_OLD}Asker-vendor: OpenAI`]) {
      for (const model of [OPUS, FABLE, ASTRA]) {
        expect(why(question(body), worker(2, model))).toBe('asker unknown');
      }
    }
    const known = `${ASKED_OLD}Asker-vendor: OpenAI\nAsker-worker: octo/mbp/w-1`;
    expect(why(question(known), worker(2, OPUS))).toBe('yes');
  });

  it('[DR-07] one pick stands: its worker is refused, a worker of the same family may give the second (valid)', () => {
    const q = question(ASKED, [pickOf(2, OPUS)]);
    expect(why(q, worker(2, OPUS))).toBe('worker picked already');
    expect(why(q, worker(3, OPUS))).toBe('yes');
    expect(why(q, worker(3, ASTRA))).toBe('yes');
  });

  it('[DR-08] one family twice makes the quorum, and no further worker may pick (valid)', () => {
    const q = question(ASKED, [pickOf(2, OPUS), pickOf(3, OPUS)]);
    expect(countedPicks(q)).toHaveLength(2);
    expect(why(q, worker(4, ASTRA))).toBe('two picks stand');
  });

  it('[DR-09] two picks of one worker id count once, also after a model change (invalid)', () => {
    const q = question(ASKED, [pickOf(2, OPUS), pickOf(2, ASTRA, 'b-way')]);
    expect(countedPicks(q)).toStrictEqual([
      { worker: 'octo/mbp/w-2', family: 'opus', vendor: 'Anthropic' },
    ]);
    expect(why(q, worker(3, FABLE))).toBe('yes');
  });

  it('[DR-10] migration: a decision with one counted pick of the vendor rule needs one more pick, and the old pick is not lost (valid)', () => {
    const q = question(ASKED_OLD, [pickOf(7, LUNA)]);
    expect(countedPicks(q)).toHaveLength(1);
    expect(why(q, worker(2, ASTRA))).toBe('yes');
    const done = question(ASKED_OLD, [pickOf(7, LUNA), pickOf(2, ASTRA)]);
    expect(countedPicks(done)).toHaveLength(2);
    expect(why(done, worker(3, ASTRA))).toBe('two picks stand');
  });

  it('[DR-11] migration: an old pick with no run and no confidence counts by its vendor (exceptional)', () => {
    const old = `PICK option=A vendor=Anthropic model=claude-sonnet-5-5: The spec names run=x model=${OPUS}.`;
    const q = question('Asker-vendor: OpenAI', [old]);
    expect(countedPicks(q)).toStrictEqual([
      { worker: undefined, family: undefined, vendor: 'Anthropic' },
    ]);
    expect(why(q, worker(2, OPUS))).toBe('yes');
    expect(countedPicks(question('Asker-vendor: OpenAI', [old, pickOf(2, OPUS)]))).toHaveLength(2);
  });

  it('[DR-12] migration: two old picks of two vendors stay a full quorum (valid)', () => {
    const q = question(ASKED_OLD, [pickOf(7, LUNA), pickOf(8, GROK, 'b-way')]);
    expect(countedPicks(q)).toHaveLength(2);
    expect(why(q, worker(2, ASTRA))).toBe('two picks stand');
  });

  it('[DR-13] a pick of the asker, of the vendor of an asker with no worker, and a second old pick of one vendor are void (invalid)', () => {
    expect(countedPicks(question(ASKED, [pickOf(1, ASTRA)]))).toStrictEqual([]);
    expect(countedPicks(question(ASKED_OLD, [pickOf(2, OPUS)]))).toStrictEqual([]);
    expect(countedPicks(question(ASKED_OLD, [pickOf(7, LUNA), pickOf(8, LUNA)]))).toHaveLength(1);
    expect(countedPicks(question(ASKED, [pickOf(2, 'claude-sonnet-5-6')]))).toStrictEqual([]);
  });

  it('[DR-14] pickFieldsOf reads only a pick marker, and it stops at the reason (invalid)', () => {
    expect(pickFieldsOf('CLAIM stage=decide')).toBeUndefined();
    expect(pickFieldsOf('text\nPICK option=a')).toBeUndefined();
    const fields = pickFieldsOf('PICK option=a model=gpt-6-luna: because run=other@x');
    expect([...(fields ?? [])]).toStrictEqual([
      ['option', 'a'],
      ['model', 'gpt-6-luna'],
    ]);
  });

  it('[DR-15] a family is a whole word of the model id, and the setup file adds a family with one line (valid)', () => {
    const text = [
      '- Top model for decisions: `opus`.',
      '- Top model for decisions: `astra`. More text.',
      '- Top model for decisions: `opus`.',
      '- Top model for decisions: none.',
    ].join('\n');
    expect(topModelsOf(text)).toStrictEqual(['opus', 'astra']);
    expect(topModelsOf('- The review model: `gpt-6-luna`.')).toStrictEqual([]);
    expect(topFamilyOf('opus', TOP)).toBe('opus');
    expect(topFamilyOf('anthropic/claude-opus-5-6', TOP)).toBe('opus');
    expect(topFamilyOf(ASTRA, TOP)).toBe('astra');
    expect(topFamilyOf('gpt-6-astral', TOP)).toBeUndefined();
    expect(topFamilyOf(OPUS, [])).toBeUndefined();
  });

  it('[DR-16] the rank prefers another family than the pick that stands, then another vendor than the asker (valid)', () => {
    const q = question(ASKED, [pickOf(2, OPUS)]);
    expect(decideRank(q, worker(3, ASTRA))).toBe(0);
    expect(decideRank(q, worker(3, FABLE))).toBe(1);
    expect(decideRank(q, worker(3, OPUS))).toBe(3);
    expect(decideRank(question(ASKED), worker(3, OPUS))).toBe(1);
  });
});
