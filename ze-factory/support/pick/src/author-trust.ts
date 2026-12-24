export const TRUSTED_ASSOCIATIONS: readonly string[] = Object.freeze([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
]);

export interface AuthorTrust {
  readonly trustedLogins: readonly string[];
}

export const NO_TRUSTED_LOGINS: AuthorTrust = Object.freeze({
  trustedLogins: Object.freeze([]),
});

export function isTrustedAuthor(
  author: { readonly login: string; readonly association: string },
  trust: AuthorTrust,
): boolean {
  if (author.login === '') return false;
  if (TRUSTED_ASSOCIATIONS.includes(author.association.toUpperCase())) return true;
  const login = author.login.toLowerCase();
  return trust.trustedLogins.some((listed) => listed.toLowerCase() === login);
}

export function withOwnLogin(trust: AuthorTrust, login: string): AuthorTrust {
  return login === '' ? trust : { trustedLogins: [...trust.trustedLogins, login] };
}
