import { z } from 'zod/mini';
import { throwNow } from '../../../kernel/test/support/ops.ts';

export const User = z.object({
  name: z.string('name must be text'),
  age: z.number('age must be a number'),
});

export const NumericText = z.pipe(z.string(), z.transform(Number));

export const EarlyAbort = z
  .string()
  .check(z.minLength(5, { error: 'short', abort: true }), z.regex(/^[a-z]+$/, 'lower'));

export const AllIssues = z.string().check(z.minLength(5, 'short'), z.regex(/^[a-z]+$/, 'lower'));

export const When = z.codec(z.iso.datetime(), z.date(), {
  decode: (text) => new Date(text),
  encode: (date) => date.toISOString(),
});

export const Event = z.object({ at: When, tags: z.array(z.string()) });

export const CODEC_FAULT = new Error('bad codec');

export const FaultyCodec = z.codec(z.string(), z.number(), {
  decode: (text) => Number(text),
  encode: () => throwNow(CODEC_FAULT),
});

export const Plain = z.string();

export const LoginForm = z.object({ password: z.string().check(z.minLength(8, 'too short')) });
