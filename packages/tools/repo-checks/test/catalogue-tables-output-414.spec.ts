import { readFileSync } from 'node:fs';
import { expect, it } from '@rstest/core';
import { syncCatalogueTables } from '../src/catalogue-tables.ts';
import { REPOSITORY_ROOT } from '../src/index.ts';

const GUIDE = `${REPOSITORY_ROOT}/docs/agent-guide/agent-guide.md`;
const MATRIX = `${REPOSITORY_ROOT}/docs/architecture/arc42/G3.md`;

it('[QGTB-414] print the exact generated guide blocks', () => {
  const result = syncCatalogueTables(GUIDE, MATRIX, 'write');
  expect(result.kind).toBe('ok');
  const text = readFileSync(GUIDE, 'utf8');
  const auditStart = text.indexOf('<!-- generated:qg-10-audit -->');
  const auditEnd = text.indexOf('<!-- /generated:qg-10-audit -->', auditStart);
  const rulesStart = text.indexOf('<!-- generated:catalogue-rules -->');
  const rulesEnd = text.indexOf('<!-- /generated:catalogue-rules -->', rulesStart);
  const generated = [
    text.slice(auditStart, auditEnd + '<!-- /generated:qg-10-audit -->'.length),
    text.slice(rulesStart, rulesEnd + '<!-- /generated:catalogue-rules -->'.length),
  ].join('\n');
  expect(generated).toBe('');
});
