import { z } from 'zod/mini';

export const name = z.string().min(1);
export const maybe = z.string().optional();
export const nothing = z.string().nullable();
export const fallback = z.string().default('');
export const valid = z.string().refine((text) => text.length > 0);
// oxfmt-ignore
export const length = z.string().transform((text) => text.length);
export const unknownMin = z.optional(z.string()).min(1);
export const unknownMax = z.nullable(z.number()).max(2);
// oxfmt-ignore
export const withNote = z.string()/* keep */.optional();
export const both = z.string().optional().default('ok');
