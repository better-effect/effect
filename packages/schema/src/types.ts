/** @mirrors @standard-schema/spec */
export type StandardPathSegment = PropertyKey | { readonly key: PropertyKey };

/** @mirrors @standard-schema/spec */
export interface StandardIssue {
  readonly message: string;
  readonly path?: readonly StandardPathSegment[] | undefined;
}

/** @mirrors @standard-schema/spec */
export type StandardResult<Out> =
  | { readonly value: Out; readonly issues?: undefined }
  | { readonly issues: readonly StandardIssue[] };

/** @mirrors @standard-schema/spec */
export interface StandardSchema<In = unknown, Out = In> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<Out> | Promise<StandardResult<Out>>;
    readonly types?: { readonly input: In; readonly output: Out } | undefined;
  };
}

/** @mirrors @standard-schema/spec */
export interface StandardJSONSchemaOptions {
  readonly target: string;
  readonly libraryOptions?: Record<string, unknown> | undefined;
}

/** @mirrors @standard-schema/spec */
export interface StandardJSONSchema<In = unknown, Out = In> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly types?: { readonly input: In; readonly output: Out } | undefined;
    readonly jsonSchema: {
      readonly input: (options: StandardJSONSchemaOptions) => Record<string, unknown>;
      readonly output: (options: StandardJSONSchemaOptions) => Record<string, unknown>;
    };
  };
}

/**
 * The type of the input that a schema accepts.
 * @see https://better-effect.dev/api/schema/InferInput
 */
export type InferInput<S extends StandardSchema | StandardJSONSchema> = NonNullable<
  S['~standard']['types']
>['input'];

/**
 * The type of the value that a schema gives after a successful check.
 * @see https://better-effect.dev/api/schema/InferOutput
 */
export type InferOutput<S extends StandardSchema | StandardJSONSchema> = NonNullable<
  S['~standard']['types']
>['output'];

/**
 * One problem that a validator found: a message and the path to the value.
 * @see https://better-effect.dev/api/schema/Issue
 */
export interface Issue {
  readonly message: string;
  readonly path: readonly PropertyKey[];
}

/**
 * The options of `formatIssues`: the `includeInput` option (default: `false`) controls whether each line shows the found value.
 * @see https://better-effect.dev/api/schema/FormatIssuesOptions
 */
export type FormatIssuesOptions =
  | { readonly includeInput?: false }
  | { readonly includeInput: true; readonly input: unknown };

/**
 * The JSON Schema drafts that `jsonSchema` can write.
 * @see https://better-effect.dev/api/schema/JSONSchemaTarget
 */
export type JSONSchemaTarget = 'draft-2020-12' | 'draft-07';

/**
 * The options of `jsonSchema`: the target draft and the `strict` option (default: `false`) for throwing on a failed conversion.
 * @see https://better-effect.dev/api/schema/JSONSchemaOptions
 */
export interface JSONSchemaOptions {
  readonly target?: JSONSchemaTarget;
  readonly strict?: boolean;
}

/**
 * The JSON Schema document that `jsonSchema` returns, with its `$schema` address.
 * @see https://better-effect.dev/api/schema/JSONSchemaDocument
 */
export interface JSONSchemaDocument {
  readonly $schema: string;
  readonly [keyword: string]: unknown;
}
