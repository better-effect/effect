import type { Scope } from '@oxlint/plugins';
import { notImplemented } from './not-implemented.ts';

/** Lower-camel dependency key of a service class (`SQSClient` gives `sqsClient`); a leading acronym is fully lower-cased. */
export function depKey(className: string): string {
  return notImplemented(className);
}

/** False when `name` is declared in `scope` or any enclosing scope, or imported from elsewhere. */
export function canIntroduceName(scope: Scope, name: string): boolean {
  return notImplemented(scope, name);
}
