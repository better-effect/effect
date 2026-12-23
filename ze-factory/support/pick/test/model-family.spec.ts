import { describe, expect, it } from '@rstest/core';
import {
  CLAUDE_FAMILIES,
  familyOf,
  idOfModel,
  isFamilyName,
  sameModelOrFamily,
} from '../src/model-family.ts';
import { vendorOf } from '../src/vendors.ts';

const RULES = [
  { prefix: 'claude-', vendor: 'Anthropic' },
  { prefix: 'gpt-', vendor: 'OpenAI' },
];

describe('model family: unit tests generated from this BDD description: Given a model word that is a family name or an exact id, When the picker asks for its family, its id form, its vendor or its match with another word, Then opus, sonnet, haiku and fable are the families, an exact claude id belongs to its family, the family name and an id of that family match each other, two different exact ids do not match, and an unknown word has no family (PMF-01 to PMF-07)', () => {
  it('[PMF-01] the families are opus, sonnet, haiku and fable and nothing else is a family name (valid)', () => {
    expect([...CLAUDE_FAMILIES]).toStrictEqual(['opus', 'sonnet', 'haiku', 'fable']);
    expect(['opus', 'sonnet', 'haiku', 'fable'].every((name) => isFamilyName(name))).toBe(true);
    for (const word of ['Opus', 'Fable', 'claude-opus', '', 'opus ']) {
      expect(isFamilyName(word)).toBe(false);
    }
  });

  it('[PMF-02] familyOf gives the family of a name and of an exact id, also with a dot or a date in the id (valid)', () => {
    expect(familyOf('opus')).toBe('opus');
    expect(familyOf('claude-opus-5-5')).toBe('opus');
    expect(familyOf('claude-sonnet-5.5')).toBe('sonnet');
    expect(familyOf('Claude-Haiku-5-5-20261201')).toBe('haiku');
    expect(familyOf('fable')).toBe('fable');
    expect(familyOf('claude-fable-5-2')).toBe('fable');
  });

  it('[PMF-03] familyOf gives nothing for an unknown word and for an id that only starts like a family (invalid)', () => {
    for (const word of [
      'gpt-6-luna',
      'claude-fablex-2',
      'claude-opusx-1',
      'claude-',
      '',
      'opusx',
    ]) {
      expect(familyOf(word)).toBeUndefined();
    }
  });

  it('[PMF-04] a family name and an exact id of that family match in both orders, and a word matches itself (valid)', () => {
    expect(sameModelOrFamily('haiku', 'claude-haiku-5-5')).toBe(true);
    expect(sameModelOrFamily('claude-haiku-5-5', 'haiku')).toBe(true);
    expect(sameModelOrFamily('claude-haiku-5-5', 'claude-haiku-5-5')).toBe(true);
    expect(sameModelOrFamily('gpt-6-luna', 'gpt-6-luna')).toBe(true);
  });

  it('[PMF-05] two other families, two different exact ids and an unknown word do not match (invalid)', () => {
    expect(sameModelOrFamily('haiku', 'claude-opus-5-5')).toBe(false);
    expect(sameModelOrFamily('fable', 'claude-opus-5-5')).toBe(false);
    expect(sameModelOrFamily('fable', 'claude-fable-5-2')).toBe(true);
    expect(sameModelOrFamily('haiku', 'sonnet')).toBe(false);
    expect(sameModelOrFamily('claude-haiku-4-5', 'claude-haiku-5-5')).toBe(false);
    expect(sameModelOrFamily('haiku', 'gpt-6-luna')).toBe(false);
    expect(sameModelOrFamily('haiku', '')).toBe(false);
  });

  it('[PMF-06] idOfModel gives the claude id form of a family name and leaves every other word as it is (valid)', () => {
    expect(idOfModel('opus')).toBe('claude-opus');
    expect(idOfModel('claude-opus-5-5')).toBe('claude-opus-5-5');
    expect(idOfModel('gpt-6-luna')).toBe('gpt-6-luna');
  });

  it('[PMF-07] the vendor of a family name is the vendor of the claude prefix, also behind a provider path, and an unknown word is its own vendor (valid, exceptional)', () => {
    expect(vendorOf('opus', RULES)).toBe('Anthropic');
    expect(vendorOf('haiku', RULES)).toBe('Anthropic');
    expect(vendorOf('anthropic/sonnet', RULES)).toBe('Anthropic');
    expect(vendorOf('claude-opus-5-5', RULES)).toBe('Anthropic');
    expect(vendorOf('fable', RULES)).toBe('Anthropic');
    expect(vendorOf('mystery', RULES)).toBe('mystery');
    expect(vendorOf('opus', [])).toBe('opus');
  });
});
