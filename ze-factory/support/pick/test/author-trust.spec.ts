import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  NO_TRUSTED_LOGINS,
  actingLogin,
  botsOf,
  isTrustedAuthor,
  trustFromFile,
  trustOfConfig,
  withOwnLogin,
} from '../src/index.ts';

const BOT = 'runner-app[bot]';
const TRUST = Object.freeze({ trustedLogins: Object.freeze([]), actsFor: { [BOT]: 'octo' } });

function trusted(login: string): boolean {
  return isTrustedAuthor({ login, association: 'NONE' }, TRUST);
}

describe('trust of the bot of the runner: unit tests generated from this BDD description: Given a config that says for which login a bot acts, When an author is judged, Then only that exact bot is trusted and reads as that login, and each other bot, a user with the name of the bot and an odd config give no trust', () => {
  it('[PAT-01] the listed bot is trusted and reads as its login, in any letter case (valid)', () => {
    expect([trusted(BOT), trusted('Runner-App[bot]')]).toStrictEqual([true, true]);
    expect(actingLogin(BOT, TRUST)).toBe('octo');
    expect(botsOf('OCTO', TRUST)).toStrictEqual([BOT]);
    expect(withOwnLogin(TRUST, 'dev2').actsFor).toStrictEqual(TRUST.actsFor);
  });

  it('[PAT-02] another bot, a user with the name of the bot and a name around it are not trusted and keep their name (invalid)', () => {
    for (const login of ['other[bot]', 'runner-app', `x${BOT}`, `${BOT}x`, 'octo', '']) {
      expect(trusted(login)).toBe(false);
      expect(actingLogin(login, TRUST)).toBe(login);
    }
    expect(botsOf('dev2', TRUST)).toStrictEqual([]);
  });

  it('[PAT-03] the config text gives the bots, and an odd text gives no trust (valid, exceptional)', () => {
    const text = JSON.stringify({
      github: { actsFor: { [BOT]: 'octo', plain: 'x', 'a[bot]': 7 } },
    });
    expect(trustOfConfig(text).actsFor).toStrictEqual({ [BOT]: 'octo' });
    for (const odd of ['', '{', '[]', '{"github":5}', '{"github":{"actsFor":[]}}']) {
      expect(trustOfConfig(odd)).toBe(NO_TRUSTED_LOGINS);
    }
  });

  it('[PAT-04] a config file is read, and a missing one gives no trust (valid, exceptional)', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'ad-trust-'));
    const file = path.join(folder, 'config.json');
    expect(trustFromFile(file)).toBe(NO_TRUSTED_LOGINS);
    writeFileSync(file, JSON.stringify({ github: { actsFor: { [BOT]: 'octo' } } }));
    expect(trustFromFile(file).actsFor).toStrictEqual({ [BOT]: 'octo' });
    rmSync(folder, { recursive: true, force: true });
  });
});
