import { ownerOfBot } from './acting-login.ts';
import type { AuthorTrust } from './acting-login.ts';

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
