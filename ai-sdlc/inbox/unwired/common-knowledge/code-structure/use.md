# How `use()` is typed

- `use()` is typed by variance: `use<B>(sub: Op<B, E, R>)`.
- Our lint rule gives the readable message "not declared".
