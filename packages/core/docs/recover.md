# recover

Handles the failures of an op by error name and returns the value of the matching handler.

```dts
export declare function recover<A, E, R, H extends Handlers<E>>(op: Op<A, E, R>, handlers: H & ValueHandlers<H>, ..._unknownTags: UnknownTags<E, H>): NoInfer<Recovered<Op<A, E, R>, H>>;
```

## Examples

No examples yet.
