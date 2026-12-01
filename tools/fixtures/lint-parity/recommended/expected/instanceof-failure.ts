import { NamedError } from '@better-effect/core';

class Absent extends NamedError('Absent')<{ id: string }> {}
class Vanished extends NamedError('Vanished')<{ id: string }> {}

export function label(e: Absent | Vanished): string {
  if (e.name === 'Absent') {
    return `missing ${e.id}`;
  }
  return `gone ${e.id}`;
}
