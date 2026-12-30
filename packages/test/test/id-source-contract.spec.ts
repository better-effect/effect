import { cryptoIds } from '@better-effect/core';
import { fakeIds } from '../src/fake-ids.ts';
import { idSourceContract } from './support/id-source-contract.ts';

idSourceContract({ prefix: 'IDC', name: 'cryptoIds', make: () => cryptoIds });
idSourceContract({ prefix: 'IDF', name: 'fakeIds', make: () => fakeIds({ seed: 7 }) });
