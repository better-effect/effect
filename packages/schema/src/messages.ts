export const NO_ENCODE_MESSAGE =
  'encode needs a validator that can run backwards: wrap the schema in codec(schema, encodeFn)';

export const NOT_ZOD_MESSAGE = 'encode: a schema with vendor zod must be a zod/mini or zod schema';

export const INVALID_JSON_MESSAGE = 'the text is not valid JSON';

export const UNSERIALIZABLE_MESSAGE =
  'the encoded value cannot be written as JSON because it has a cycle or a BigInt';

export const NO_JSON_FORM_MESSAGE =
  'the encoded value has no JSON form because it is undefined, a function or a symbol';
