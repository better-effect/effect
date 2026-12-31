import { TEMPLATES } from '../../src/generate.ts';

export function policyFiles(): Readonly<Record<string, string>> {
  const found = Object.entries(TEMPLATES).find(([id]) => id === 'airlocks/policies.ts');
  if (found === undefined) return {};
  return {
    'src/policies.ts': found[1].text({ importStyle: 'packages', extension: '.ts' }),
  };
}
