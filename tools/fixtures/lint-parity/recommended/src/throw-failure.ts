import { NamedError, op } from '@better-effect/core';

class NotFound extends NamedError('NotFound')<{ id: string }> {}

export const find = (id: string) =>
  op<{ errors: NotFound }>('find')(async ({ fail }) => {
    if (id === '') {
      throw new NotFound({ id });
    }
    return id;
  });
