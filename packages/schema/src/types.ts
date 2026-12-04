// Structural declarations of the Standard Schema contract, as far as this package reads it.
// Own declarations (zero dependencies); every compliant validator is assignable.

/** A path segment as a validator may report it: a plain key, or an object holding the key. */
export type StandardPathSegment = PropertyKey | { readonly key: PropertyKey };

/** One problem as a validator reports it. Validators may add fields; this package reads only these two. */
export interface StandardIssue {
  readonly message: string;
  readonly path?: readonly StandardPathSegment[] | undefined;
}

/** What `validate` returns: the output value, or a non-empty list of issues. */
export type StandardResult<Out> =
  | { readonly value: Out; readonly issues?: undefined }
  | { readonly issues: readonly StandardIssue[] };

/** Any Standard Schema v1 validator. */
export interface StandardSchema<In = unknown, Out = In> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<Out> | Promise<StandardResult<Out>>;
    readonly types?: { readonly input: In; readonly output: Out } | undefined;
  };
}

/** Options a Standard JSON Schema converter receives. */
export interface StandardJsonSchemaOptions {
  readonly target: string;
  readonly libraryOptions?: Record<string, unknown> | undefined;
}

/** A validator that also implements the Standard JSON Schema v1 interface. */
export interface StandardJsonSchema<In = unknown, Out = In> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly types?: { readonly input: In; readonly output: Out } | undefined;
    readonly jsonSchema: {
      readonly input: (options: StandardJsonSchemaOptions) => Record<string, unknown>;
      readonly output: (options: StandardJsonSchemaOptions) => Record<string, unknown>;
    };
  };
}

/** Input type of a validator. */
export type InferInput<S extends StandardSchema | StandardJsonSchema> = NonNullable<
  S['~standard']['types']
>['input'];

/** Output type of a validator. */
export type InferOutput<S extends StandardSchema | StandardJsonSchema> = NonNullable<
  S['~standard']['types']
>['output'];

/** One problem in a ParseError: the validator's message and the key path from the root. */
export interface Issue {
  readonly message: string;
  readonly path: readonly PropertyKey[];
}

/** Options of `formatIssues`: showing input needs the input. */
export type FormatIssuesOptions =
  | { readonly includeInput?: false }
  | { readonly includeInput: true; readonly input: unknown };

/** JSON Schema dialects this package promises. */
export type JsonSchemaTarget = 'draft-2020-12' | 'draft-07';

/** Options of `jsonSchema`. */
export interface JsonSchemaOptions {
  /** Dialect. Default `'draft-2020-12'`. */
  readonly target?: JsonSchemaTarget;
  /** `false` (default): leave out what cannot be expressed. `true`: rethrow the converter's error. */
  readonly strict?: boolean;
}

/** A JSON Schema document: plain JSON data with `$schema` naming the dialect. */
export type JsonSchemaDocument = {
  readonly $schema: string;
  readonly [keyword: string]: unknown;
};

export type StandardJSONSchemaOptions = StandardJsonSchemaOptions;

export type StandardJSONSchema<In = unknown, Out = In> = StandardJsonSchema<In, Out>;

export type JSONSchemaTarget = JsonSchemaTarget;

export type JSONSchemaOptions = JsonSchemaOptions;

export type JSONSchemaDocument = JsonSchemaDocument;
