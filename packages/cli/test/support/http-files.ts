import { TEMPLATES } from '../../src/generate.ts';

type Style = Parameters<(typeof TEMPLATES)['airlocks/http.ts']['text']>[0];

export const HTTP_ID = 'airlocks/http.ts';
export const RESPONSE_ID = 'src/http-response.ts';

const HTTP_IDS: readonly string[] = Object.freeze([HTTP_ID, RESPONSE_ID]);

export function httpFiles(style: Style): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(TEMPLATES)
      .filter(([id]) => HTTP_IDS.includes(id))
      .map(([id, template]) => [id, template.text(style)]),
  );
}

export function httpText(style: Style): string {
  return Object.values(httpFiles(style)).join('\n');
}
