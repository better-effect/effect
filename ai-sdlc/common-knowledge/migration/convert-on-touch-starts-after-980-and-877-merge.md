# Convert-on-touch starts after #980 and #877 merge

. Until then, a plan lists the unconverted files it touches, converts nothing and adds no `Depends on` for them. New files follow every rule on main. The `changed-lint` gate switches on with the kernel (#1421). A PR it blocks waits for #1421, then merges `origin/main` and reruns the preflight.
