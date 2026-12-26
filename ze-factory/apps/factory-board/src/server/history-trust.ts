import { isRecord } from '@better-effect/kernel/guards';
import { actingLogin, isTrustedAuthor, NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import type { AuthorTrust } from '@better-effect/tools-pick';

type Obj = Record<string, unknown>;

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function loginOf(author: Obj): string {
  const login = text(author['login']);
  return author['__typename'] === 'Bot' && login !== '' ? `${login}[bot]` : login;
}

export function authorOfNode(node: Obj, trust: AuthorTrust = NO_TRUSTED_LOGINS): string {
  return actingLogin(loginOf(isRecord(node['author']) ? node['author'] : {}), trust);
}

export function isTrustedNode(node: Obj, trust: AuthorTrust = NO_TRUSTED_LOGINS): boolean {
  const author = isRecord(node['author']) ? node['author'] : {};
  return isTrustedAuthor(
    { login: loginOf(author), association: text(node['authorAssociation']) },
    trust,
  );
}

export function isSameRepository(node: Obj, repository: string): boolean {
  const head = isRecord(node['headRepository']) ? node['headRepository'] : {};
  const name = text(head['nameWithOwner']);
  return name !== '' && name.toLowerCase() === repository.toLowerCase();
}
