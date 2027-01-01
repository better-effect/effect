# failureSchema

## `failureSchema`

Builds a schema that decodes the JSON forms of the given named error classes.

```dts
export declare const failureSchema: <const Cases extends readonly FailureCase[]>(...cases: Cases) => FailureSchema<InstanceType<Cases[number][0]>>;
```

## `FailureSchema`

A schema that decodes the JSON form of one of the given named errors.

```dts
export type FailureSchema<E> = StandardSchema<unknown, E>;
```

## Examples

No examples yet.
