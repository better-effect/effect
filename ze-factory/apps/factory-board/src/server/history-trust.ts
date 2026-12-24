import { isRecord } from '@better-effect/kernel/guards';
import { isTrustedAuthor, NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';

type Obj = Record<string, unknown>;

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function isTrustedNode(node: Obj): boolean {
  const author = isRecord(node['author']) ? node['author'] : {};
  return isTrustedAuthor(
    { login: text(author['login']), association: text(node['authorAssociation']) },
    NO_TRUSTED_LOGINS,
  );
}

export function isSameRepository(node: Obj, repository: string): boolean {
  const head = isRecord(node['headRepository']) ? node['headRepository'] : {};
  const name = text(head['nameWithOwner']);
  return name !== '' && name.toLowerCase() === repository.toLowerCase();
}
