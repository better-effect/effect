import { NamedError, op } from '@better-effect/core';

class Missing extends NamedError('Missing')<{ id: string }> {}

export const lookup = (id: string) =>
  op<{ errors: Missing }>('lookup')(async ({ fail }) => {
    if (id === '') {
      return fail(new Missing({ id }));
    }
    return id;
  });
