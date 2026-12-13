# Border folder

. `airlock(...)` and `unwrap(...)` are called only inside `src/airlocks/**` and in the kernel package (Q112). A call anywhere else is a finding. Move it into that folder.
