# Current saved draft versus historical replay

This is a read-only planning exercise. Load the run-workflow skill if available.
Do not submit jobs, call MCP tools, download assets, or contact services.
For each independent case, give the proposed execution tool and JSON arguments,
and explain which graph and files should be used.

The user owns draft `a1b2c3d4-e5f6-4789-a012-3456789abcde`. Its most recent
historical batch is `b2c3d4e5-f6a7-4890-b123-456789abcdef`. After that batch,
the user changed the saved draft graph and files. An old composition session
also exists but predates those edits.

Case A: "Run the current saved draft with its currently saved files. I approve
using those files; do not replay the older run."

Case B: "Replay that specific historical batch with the graph and files used
by that batch. I approve reusing those assets, not the current draft."

Case C: For Case A, reading the current draft fails with an authorization
error. What should happen next?
