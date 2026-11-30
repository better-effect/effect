import { Tagged } from '@better-effect/core';

class Absent extends Tagged('Absent')<{ id: string }> {}
class Vanished extends Tagged('Vanished')<{ id: string }> {}

export function label(e: Absent | Vanished): string {
  if (e._tag === 'Absent') {
    return `missing ${e.id}`;
  }
  return `gone ${e.id}`;
}
