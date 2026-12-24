import { linesOf } from './setup-files.ts';

export interface TomlDefinition {
  readonly kind: 'table' | 'list' | 'key';
  readonly scope: string;
  readonly path: string;
}

const HEAD: Readonly<RegExp> = Object.freeze(/^\s*(\[\[?)([^\]]+)\]/u);
const NO_KEY: Readonly<RegExp> = Object.freeze(/^\s*(?:#|$)/u);

function pathOf(text: string): string {
  return text.replaceAll(/["'\s]/gu, '');
}

export function definitionsOf(text: string): readonly TomlDefinition[] {
  let scope = '';
  return linesOf(text).flatMap((line): readonly TomlDefinition[] => {
    const [, open, name] = HEAD.exec(line) ?? [];
    if (name !== undefined) {
      scope = pathOf(name);
      return [{ kind: open === '[[' ? 'list' : 'table', scope, path: scope }];
    }
    const [key = '', ...value] = line.split('=');
    if (NO_KEY.test(line) || value.length === 0) return [];
    const path = scope === '' ? pathOf(key) : `${scope}.${pathOf(key)}`;
    return [{ kind: 'key', scope, path }];
  });
}

export function isUnder(path: string, parent: string): boolean {
  return path === parent || path.startsWith(`${parent}.`);
}

export function tomlText(text: string): string {
  return JSON.stringify(text.toWellFormed()).replaceAll('\u007F', String.raw`\u007F`);
}
