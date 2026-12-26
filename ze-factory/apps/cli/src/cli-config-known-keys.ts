import { notImplemented } from '@better-effect/kernel';

type Plain = boolean | number | string | null | undefined | readonly Plain[];
type KnownEntry<Value> = [Value] extends [Plain]
  ? 'value'
  : Value extends readonly (infer Item)[]
    ? 'own-reader' | { readonly each: KnownKeys<Item> }
    : string extends keyof Value
      ? 'own-reader' | { readonly each: KnownKeys<Value[keyof Value]> }
      : 'own-reader' | { readonly keys: KnownKeys<Value> };

export type KnownKeys<Section> = {
  readonly [Key in keyof Section]-?: KnownEntry<NonNullable<Section[Key]>>;
};

export const unknownKeysIn: (root: unknown) => readonly string[] = notImplemented;
