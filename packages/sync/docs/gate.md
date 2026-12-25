# gate

## `gate`

Makes a gate that is closed unless `startOpen` is true.

```dts
export declare const gate: (options?: GateOptions) => Gate;
```

## `Gate`

A latch: waiters pass while it is open and wait while it is closed.

```dts
export interface Gate {
    readonly open: () => void;
    readonly close: () => void;
    readonly pulse: () => void;
    readonly wait: (options?: GateWaitOptions) => Promise<void>;
    readonly closed: boolean;
}
```

## Examples

No examples yet.
