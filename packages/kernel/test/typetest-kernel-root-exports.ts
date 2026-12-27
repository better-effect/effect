import type { Result, Work } from '../src/index.ts';
import { expectEqual } from './support/expect-type.ts';

expectEqual<Work, Promise<Result<unknown, unknown>>>();
