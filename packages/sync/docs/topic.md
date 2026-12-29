# topic

## `topic`

Makes a broadcast topic whose subscriptions each hold at most `capacity` live messages.

```dts
export declare const topic: <T extends Item>(capacity: number, options?: TopicOptions) => Topic<T>;
```

## `Topic`

Sends each message to all of its subscriptions.

```dts
export interface Topic<T extends Item> {
    readonly publish: (value: T, options?: PublishOptions) => Promise<boolean>;
    readonly tryPublish: (value: T) => boolean;
    readonly subscribe: () => Subscription<T>;
    readonly subscribers: number;
    readonly capacity: number;
    readonly closed: boolean;
    readonly closeReason: unknown;
    readonly done: Promise<void>;
    readonly close: (options?: CloseOptions) => boolean;
}
```

## Examples

No examples yet.
