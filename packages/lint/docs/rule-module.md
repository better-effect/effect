# RuleModule

The shape of one rule object of the plugin.

```dts
export interface RuleModule {
    readonly meta: {
        readonly type: 'problem' | 'suggestion';
        readonly docs: {
            readonly description: string;
            readonly url: string;
        };
        readonly fixable?: 'code';
        readonly hasSuggestions?: boolean;
        readonly schema: readonly object[];
        readonly messages: Readonly<Record<string, string>>;
    };
    readonly create: (context: unknown) => Readonly<Record<string, (node: never) => void>>;
}
```

## Examples

No examples yet.
