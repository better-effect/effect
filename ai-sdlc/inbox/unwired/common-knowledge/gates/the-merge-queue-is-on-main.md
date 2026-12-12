# The merge queue is on main

The code reviewer adds a merge-ready PR to the queue ("approve code", "queue a merge"); the queue runs the full check and merges or ejects it ("return a pr that failed to merge"). There is no merge lock: `claim/merge-0` is retired. The sweep never merges.
