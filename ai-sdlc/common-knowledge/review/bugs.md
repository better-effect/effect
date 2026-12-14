# Bug knowledge

- Tests cover valid, invalid and exceptional paths. A path without a test is a place to look.
- An expected error is returned with `fail(...)`. A thrown error outside the kernel is a bug.
- A `switch` over a union ends with `satisfies never`. A missing case is a bug.
