import { NamedError } from '../../src/index.ts';
import {
  expectNotAssignable,
  expectType,
  typeOnly,
} from '../../../kernel/test/support/expect-type.ts';
import { Forbidden, NotFound } from './fixtures.ts';

class Other extends NamedError('Other') {}

typeOnly(() => {
  const e = new NotFound({ id: '42' });
  expectType<'NotFound'>()(e.name);
  expectType<string>()(e.id);
  const asError: Error = e;
  expectType<Error>()(asError);
  expectType<Forbidden>()(new Forbidden());
  // @ts-expect-error -- fields are required when the class declares them
  new NotFound();
  // @ts-expect-error -- wrong field type
  new NotFound({ id: 42 });
  // @ts-expect-error -- fields are read-only
  e.id = '43';
  expectNotAssignable<Forbidden, Other>();
});
