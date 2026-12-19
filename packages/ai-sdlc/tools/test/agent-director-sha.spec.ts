import { describe, expect, it } from '@rstest/core';
import { sameSha } from '../agent-director/src/sha.ts';

const FULL = 'abcdef0123456789abcdef0123456789abcdef01';

describe('sha: unit tests generated from this BDD description: Given two commit ids, full or abbreviated, When sameSha compares them, Then equal ids and an abbreviation of at least seven characters that starts the other id are the same commit, and a shorter abbreviation, an empty id or a different id is not', () => {
  it('[ADSH-01] two equal full ids are the same commit', () => {
    expect(sameSha(FULL, FULL)).toBe(true);
  });

  it('[ADSH-02] an abbreviation of seven or more characters is the same commit, in both orders', () => {
    expect(sameSha(FULL.slice(0, 7), FULL)).toBe(true);
    expect(sameSha(FULL, FULL.slice(0, 12))).toBe(true);
  });

  it('[ADSH-03] an abbreviation of six characters is not enough', () => {
    expect(sameSha(FULL.slice(0, 6), FULL)).toBe(false);
  });

  it('[ADSH-04] an empty id or a dash is never the same commit as an id', () => {
    expect(sameSha('', FULL)).toBe(false);
    expect(sameSha(FULL, '')).toBe(false);
    expect(sameSha('', '')).toBe(false);
    expect(sameSha('-', FULL)).toBe(false);
    expect(sameSha(undefined, FULL)).toBe(false);
    expect(sameSha(FULL, undefined)).toBe(false);
  });

  it('[ADSH-05] a different id with the same first characters is a different commit', () => {
    expect(sameSha(`${FULL.slice(0, 9)}ffff`, FULL)).toBe(false);
  });
});
