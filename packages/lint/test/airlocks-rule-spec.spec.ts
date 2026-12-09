import { describe, expect, it } from '@rstest/core';
import { RuleNameError, requireRuleName } from '../src/airlocks/rule-spec.ts';

const requireName = (name: string) => (): void => {
  requireRuleName(name);
};
const MISSING_NAME = 'defineYagniRule: a rule needs a name';

describe('rule spec airlock', () => {
  it('[RN-01] requireRuleName returns for a rule name (valid)', () => {
    expect(requireName('prefix')).not.toThrow();
  });

  it('[RN-02] requireRuleName throws a RuleNameError with the message for an empty name (invalid)', () => {
    expect(requireName('')).toThrow(RuleNameError);
    expect(requireName('')).toThrow(MISSING_NAME);
    expect(requireName('')).toThrow(expect.objectContaining({ name: 'RuleNameError' }));
  });

  it('[RN-03] requireRuleName accepts a name of spaces (exceptional)', () => {
    expect(requireName('  ')).not.toThrow();
  });
});
