import { expectEqual, typeOnly } from './support/expect-type.ts';

interface Fixed {
  readonly id: string;
}

interface Mutable {
  id: string;
}

interface Optional {
  readonly id?: string;
}

interface Present {
  readonly id: string | undefined;
}

type Anything = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- the any type is the scenario

typeOnly(() => {
  expectEqual<string, string>();
  expectEqual<Fixed, { readonly id: string }>();
  // @ts-expect-error -- any is not identical to string
  expectEqual<Anything, string>();
  // @ts-expect-error -- string is not identical to any
  expectEqual<string, Anything>();
  // @ts-expect-error -- a readonly property is not identical to a mutable one
  expectEqual<Fixed, Mutable>();
  // @ts-expect-error -- an optional property is not identical to a required one that can be undefined
  expectEqual<Optional, Present>();
});
