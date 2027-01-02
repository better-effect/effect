import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from '@rstest/core';
import { OTEL_API, OTEL_API_RANGE } from '../../../../cli/src/deps-types.ts';
import { hasFields, isStringMap, readJSON } from '../../../../cli/test/support/json-read.ts';
import { REPOSITORY_ROOT } from '../../src/index.ts';

const MANIFEST = 'ze-factory/adapters/tracing/package.json';

it('[OAR-01] [regression] OTEL_API_RANGE is the caret of the version that the specs use', () => {
  const { dependencies } = readJSON(
    readFileSync(path.join(REPOSITORY_ROOT, MANIFEST), 'utf8'),
    hasFields({ dependencies: isStringMap }),
    MANIFEST,
  );
  expect(OTEL_API_RANGE).toBe(`^${dependencies[OTEL_API] ?? 'missing'}`);
});
