import { NamedError } from '../../../kernel/src/named-error.ts';

export class NotFound extends NamedError('NotFound')<{ resource: string }> {}

export function stackOf(value: unknown): string {
  return value instanceof Error && typeof value.stack === 'string' ? value.stack : '';
}
