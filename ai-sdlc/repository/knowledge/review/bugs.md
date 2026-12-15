# Bug knowledge of this repository

- An expected error is returned with `fail(...)`. A thrown error outside the kernel is a bug.
- A `switch` over a union ends with `satisfies never`. A missing case is a bug.
