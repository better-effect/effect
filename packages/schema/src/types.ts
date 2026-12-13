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

export type InferInput<S extends StandardSchema | StandardJSONSchema> = NonNullable<
  S['~standard']['types']
>['input'];

export type InferOutput<S extends StandardSchema | StandardJSONSchema> = NonNullable<
  S['~standard']['types']
>['output'];

export interface Issue {
  readonly message: string;
  readonly path: readonly PropertyKey[];
}

export type FormatIssuesOptions =
  | { readonly includeInput?: false }
  | { readonly includeInput: true; readonly input: unknown };

export type JSONSchemaTarget = 'draft-2020-12' | 'draft-07';

export interface JSONSchemaOptions {
  readonly target?: JSONSchemaTarget;
  readonly strict?: boolean;
}

export interface JSONSchemaDocument {
  readonly $schema: string;
  readonly [keyword: string]: unknown;
}
