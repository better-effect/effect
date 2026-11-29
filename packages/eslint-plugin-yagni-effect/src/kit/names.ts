import type { Scope } from '@oxlint/plugins';

const LEADING_ACRONYM = /^([A-Z]+)(?=[A-Z][a-z]|$)/;

/** Lower-camel dependency key of a service class (`SQSClient` gives `sqsClient`); a leading acronym is fully lower-cased. */
export function depKey(className: string): string {
  if (className === '') return '';
  const acronym = LEADING_ACRONYM.exec(className);
  if (acronym?.[1] !== undefined)
    return acronym[1].toLowerCase() + className.slice(acronym[1].length);
  return className.charAt(0).toLowerCase() + className.slice(1);
}

/** False when `name` is declared in `scope` or any enclosing scope, or imported from elsewhere. */
export function canIntroduceName(scope: Scope, name: string): boolean {
  let current: Scope | null = scope;
  while (current !== null) {
    if (current.set.has(name)) return false;
    current = current.upper;
  }
  return true;
}
