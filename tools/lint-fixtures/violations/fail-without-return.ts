import { Tagged, op } from '@better-effect/core';

class NotFound extends Tagged('NotFound')<{ id: string }> {}

export const find = (id: string) =>
  op<{ errors: NotFound }>('find')(async ({ fail }) => {
    if (id === '') {
      fail(new NotFound({ id }));
    }
    return id;
  });
