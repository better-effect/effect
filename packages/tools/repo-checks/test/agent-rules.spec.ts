import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../../..');

describe('repository agent rules', () => {
  it('[AGR-08] the root manifest gives the agent step the no-comments rule', () => {
    const parsed: unknown = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(isRecord(parsed)).toBe(true);
    const field = isRecord(parsed) ? parsed['better-effect'] : undefined;
    const rules = isRecord(field) ? field['agentRules'] : undefined;
    expect(Array.isArray(rules) ? rules : []).toContain('@better-effect/no-comments');
  });
});
