import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { linkProblem, linkStays, lookOf } from '../src/login-link.ts';
import type { LinkFacts } from '../src/login-link.ts';

const HOME = path.resolve('/homes');
const LOGIN = {
  link: path.join(HOME, 'profile', 'auth.json'),
  goal: path.join(HOME, 'asked', 'auth.json'),
  record: path.join(HOME, 'profile', 'record'),
};
const LINK: LinkFacts = {
  kind: 'link',
  target: LOGIN.goal,
  made: true,
  self: false,
  login: true,
};
const OTHER = path.join(HOME, 'earlier', 'auth.json');

describe('login link: unit tests generated from this BDD description: Given the facts of a login link in a profile, When the director names what it is, Then a link to the login asked for is current, also by a relative path (LKL-01), a link elsewhere is stale only with the record of the director and foreign without it (LKL-02), a plain file and a link to itself are never touched (LKL-03), and only the link of the director goes when its login is gone (LKL-04)', () => {
  it('[LKL-01] a link to the login asked for is current (valid)', () => {
    expect(lookOf(LINK, LOGIN)).toBe('current');
    expect(lookOf({ ...LINK, target: '../asked/auth.json' }, LOGIN)).toBe('current');
    expect(linkProblem('current', LOGIN)).toBeUndefined();
  });

  it('[LKL-02] a link elsewhere needs the record of the director to be replaced (invalid)', () => {
    const elsewhere = { ...LINK, target: OTHER };
    expect(lookOf(elsewhere, LOGIN)).toBe('stale');
    expect(linkStays('stale', elsewhere)).toBe(false);
    const unknown = { ...elsewhere, made: false };
    expect(lookOf(unknown, LOGIN)).toBe('foreign');
    expect(linkStays('foreign', unknown)).toBe(true);
    expect(linkProblem('foreign', LOGIN)).toContain(
      `${LOGIN.link} does not point at ${LOGIN.goal}`,
    );
  });

  it('[LKL-03] a plain file and a link to itself stay (exceptional)', () => {
    const file: LinkFacts = { ...LINK, kind: 'file', made: false };
    expect(lookOf(file, LOGIN)).toBe('own-login');
    expect(linkStays('own-login', file)).toBe(true);
    expect(linkProblem('own-login', LOGIN)).toBeUndefined();
    const self = { ...LINK, self: true };
    expect(lookOf(self, LOGIN)).toBe('self');
    expect(linkStays('self', self)).toBe(true);
    expect(linkProblem('self', LOGIN)).toContain('the one of the profile itself');
  });

  it('[LKL-04] a current link goes with its login only when the director made it (invalid)', () => {
    const gone = { ...LINK, login: false };
    expect(linkStays('current', LINK)).toBe(true);
    expect(linkStays('current', gone)).toBe(false);
    expect(linkStays('current', { ...gone, made: false })).toBe(true);
    expect(linkStays(lookOf({ ...gone, kind: 'none' }, LOGIN), gone)).toBe(false);
  });
});
