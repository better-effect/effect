import { describe, expect, it } from '@rstest/core';
import { MAPPING } from '../src/mapping.ts';

const BEHAVIOURS = {
  'HK-01': 'no hint row writes an orElse handler that returns a bare value or throws',
  'HK-02': 'a timeout orElse option in a hint row returns an op',
  'HK-03': 'no recover handler in a hint row fails or returns an op',
  'HK-04': '[regression] a recover handler that returns a value passes the filter',
  'HK-05': '[regression] the filter names an orElse handler that returns a bare value',
  'HK-06': '[regression] a text without the call gives no finding',
} as const;

const title = (id: keyof typeof BEHAVIOURS): string => `[${id}] ${BEHAVIOURS[id]}`;

function closingIndex(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth === 0) return index;
  }
  return text.length;
}

function callArguments(text: string, callee: string): readonly string[] {
  const found: string[] = [];
  const opener = `${callee}(`;
  let from = text.indexOf(opener);
  while (from !== -1) {
    const open = from + callee.length;
    found.push(text.slice(open + 1, closingIndex(text, open)));
    from = text.indexOf(opener, open + 1);
  }
  return found;
}

function lastArgument(argumentsText: string): string {
  let depth = 0;
  let start = 0;
  for (let index = 0; index < argumentsText.length; index += 1) {
    const char = argumentsText.charAt(index);
    if ('([{'.includes(char)) depth += 1;
    if (')]}'.includes(char)) depth -= 1;
    if (char === ',' && depth === 0) start = index + 1;
  }
  return argumentsText.slice(start);
}

function bareOrElseHandlers(text: string): readonly string[] {
  return callArguments(text, 'orElse').filter((argumentsText) => {
    const handler = lastArgument(argumentsText);
    const arrow = handler.indexOf('=>');
    return (
      arrow !== -1 && /^\s*(?:undefined\b|defaultValue\b|\(\{|\{)/.test(handler.slice(arrow + 2))
    );
  });
}

function valueTimeoutOptions(text: string): readonly string[] {
  return text
    .split('orElse:')
    .slice(1)
    .filter((rest) => !/^\s*\(\)\s*=>\s*op[(<]/.test(rest));
}

function opRecoverHandlers(text: string): readonly string[] {
  return callArguments(text, 'recover').filter((argumentsText) =>
    /\bfail\(|\bop[(<]/.test(argumentsText),
  );
}

const keysWhere = (find: (text: string) => readonly string[]): readonly string[] =>
  MAPPING.filter((entry) => find(entry.replacement).length > 0).map((entry) => entry.key);

describe('handler kinds in hint rows', () => {
  it(title('HK-01'), () => {
    expect(keysWhere(bareOrElseHandlers)).toStrictEqual([]);
  });

  it(title('HK-02'), () => {
    expect(keysWhere(valueTimeoutOptions)).toStrictEqual([]);
  });

  it(title('HK-03'), () => {
    expect(keysWhere(opRecoverHandlers)).toStrictEqual([]);
  });

  it(title('HK-04'), () => {
    const text = 'recover(sub, { NotFound: () => guest })';
    expect(opRecoverHandlers(text)).toStrictEqual([]);
    expect(bareOrElseHandlers(text)).toStrictEqual([]);
  });

  it(title('HK-05'), () => {
    expect(bareOrElseHandlers('orElse(sub, () => undefined)')).toHaveLength(1);
    expect(bareOrElseHandlers('orElse(sub, (e) => { throw e; })')).toHaveLength(1);
    expect(bareOrElseHandlers('orElse(sub, () => op()(async () => undefined))')).toStrictEqual([]);
    expect(valueTimeoutOptions('timeout(sub, 5_000, { orElse: () => undefined })')).toHaveLength(1);
  });

  it(title('HK-06'), () => {
    expect(bareOrElseHandlers('map(sub, (x) => x)')).toStrictEqual([]);
    expect(valueTimeoutOptions('timeout(sub, 5_000)')).toStrictEqual([]);
    expect(opRecoverHandlers('orElse(sub, (e) => fallback(e))')).toStrictEqual([]);
  });
});
