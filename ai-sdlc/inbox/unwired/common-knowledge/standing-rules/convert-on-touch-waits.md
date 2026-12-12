# Convert-on-touch waits

([DL-224](https://github.com/better-effect/effect/issues/1318)) for #980 and #877. Until then, plans list unconverted touched files and convert nothing. The `changed-lint` gate switches on with the kernel (#1421). A PR it blocks waits for #1421, then merges `origin/main` and reruns the preflight.
