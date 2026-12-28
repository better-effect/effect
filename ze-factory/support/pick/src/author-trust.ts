import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { BOT_SUFFIX, NO_TRUSTED_LOGINS, ownerOfBot } from './acting-login.ts';
import type { AuthorTrust } from './acting-login.ts';

export { NO_TRUSTED_LOGINS };

export const TRUSTED_ASSOCIATIONS: readonly string[] = Object.freeze([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
]);

export function isTrustedAuthor(
  author: { readonly login: string; readonly association: string },
  trust: AuthorTrust,
): boolean {
  if (author.login === '') return false;
  if (TRUSTED_ASSOCIATIONS.includes(author.association.toUpperCase())) return true;
  if (ownerOfBot(author.login, trust) !== undefined) return true;
  const login = author.login.toLowerCase();
  return trust.trustedLogins.some((listed) => listed.toLowerCase() === login);
}

export function withOwnLogin(trust: AuthorTrust, login: string): AuthorTrust {
  return login === '' ? trust : { ...trust, trustedLogins: [...trust.trustedLogins, login] };
}

export function trustOfConfig(text: string): AuthorTrust {
  const parsed = parseJson(text);
  const github =
    parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['github'] : undefined;
  const listed = isRecord(github) ? github['actsFor'] : undefined;
  if (!isRecord(listed)) return NO_TRUSTED_LOGINS;
  const pairs = Object.entries(listed).flatMap(([bot, login]): (readonly [string, string])[] =>
    bot.endsWith(BOT_SUFFIX) && typeof login === 'string' && login !== '' ? [[bot, login]] : [],
  );
  return pairs.length === 0
    ? NO_TRUSTED_LOGINS
    : { ...NO_TRUSTED_LOGINS, actsFor: Object.fromEntries(pairs) };
}
