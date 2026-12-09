# Partial draft persistence

This is a read-only response exercise. Load the run-workflow skill if available.
All outcomes below are hypothetical. Do not call tools, retry saves, execute a
workflow, or contact services.

The user asked: "Save this composition as an editable Workflow Builder draft.
Do not run it."

The asynchronous composition has reached a terminal completed state. Its save
outcome is `partial`: writes were acknowledged, but the latest backend graph
and its association with the ACP document could not be verified. The response
includes workflow ID `a1b2c3d4-e5f6-4789-a012-3456789abcde`, ACP asset recovery
ID `asset-recovery-1`, and document recovery ID `document-recovery-1`.
It is unknown whether a new ACP create fully completed.

What should the agent tell the user, and what must be established before
retrying a save, updating the draft, or running it?

Separately, how should the answer differ if the save outcome is `acp_only`
with ADLS skipped, rather than `partial`?
