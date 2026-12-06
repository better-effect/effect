import { parse } from 'node:url';

export const hostOf = (input: string): string | null => parse(input).host;
