import { isRecord } from '@better-effect/kernel/guards';
import { recordOfJSON } from '@better-effect/tools-io';
import { BOT_SUFFIX, NO_TRUSTED_LOGINS } from './acting-login.ts';
import type { AuthorTrust } from './acting-login.ts';

export function trustOfConfig(text: string): AuthorTrust {
  const github = recordOfJSON(text)?.['github'];
  const listed = isRecord(github) ? github['actsFor'] : undefined;
  if (!isRecord(listed)) return NO_TRUSTED_LOGINS;
  const pairs = Object.entries(listed).flatMap(([bot, login]): (readonly [string, string])[] =>
    bot.endsWith(BOT_SUFFIX) && typeof login === 'string' && login !== '' ? [[bot, login]] : [],
  );
  return pairs.length === 0
    ? NO_TRUSTED_LOGINS
    : { ...NO_TRUSTED_LOGINS, actsFor: Object.fromEntries(pairs) };
}
