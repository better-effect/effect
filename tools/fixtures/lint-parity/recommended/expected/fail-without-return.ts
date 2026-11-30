import { Tagged, op } from '@better-effect/core';

class Missing extends Tagged('Missing')<{ id: string }> {}

export const lookup = (id: string) =>
  op<{ errors: Missing }>('lookup')(async ({ fail }) => {
    if (id === '') {
      return fail(new Missing({ id }));
    }
    return id;
  });
