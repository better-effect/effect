import { NamedError } from '../src/named-error.ts';
import { expectType, typeOnly } from './support/expect-type.ts';

class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}
class Empty extends NamedError('Empty') {}
class Hinted extends NamedError('Hinted')<{ readonly hint?: string }> {}
class Renamed extends NamedError('Renamed')<{ readonly name: string }> {}

typeOnly(() => {
  const found = new NotFound({ id: 'a' });
  expectType<string>()(found.id);
  expectType<'NotFound'>()(found.name);
  expectType<'NotFound'>()(found.toJSON().name);

  new Empty();
  new Hinted();
  new Hinted({ hint: 'x' });

  // @ts-expect-error -- a class with a required field needs the fields object
  new NotFound();
  // @ts-expect-error -- the required field id is missing
  new NotFound({});
  // @ts-expect-error -- the field id is a string
  new NotFound({ id: 1 });
  // @ts-expect-error -- a fields type cannot declare name
  new Renamed({ name: 'x' });
  // @ts-expect-error -- the error name is a string
  NamedError(42);
  // @ts-expect-error -- an error class needs a name
  NamedError();
});
