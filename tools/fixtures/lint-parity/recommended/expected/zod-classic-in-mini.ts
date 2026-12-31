import { z } from 'zod/mini';

export const name = z.string().check(z.minLength(1));
export const maybe = z.optional(z.string());
export const nothing = z.nullable(z.string());
export const fallback = z._default(z.string(), '');
export const valid = z.string().check(z.refine((text) => text.length > 0));
// oxfmt-ignore
export const length = z.pipe(z.string(), z.transform((text) => text.length));
export const unknownMin = z.optional(z.string()).min(1);
export const unknownMax = z.nullable(z.number()).max(2);
// oxfmt-ignore
export const withNote = z.optional(z.string()/* keep */);
export const both = z._default(z.optional(z.string()), 'ok');
