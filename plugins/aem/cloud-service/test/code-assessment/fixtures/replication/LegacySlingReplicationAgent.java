package com.example.replication;

import org.apache.sling.api.resource.ResourceResolver;
import org.apache.sling.replication.agent.ReplicationAgent;
import org.apache.sling.replication.communication.ReplicationActionType;
import org.apache.sling.replication.communication.ReplicationRequest;

// Pre-rename Sling Replication API (org.apache.sling.replication.core), not in the Cloud Service SDK — must be flagged.
public class LegacySlingReplicationAgent {
    private ReplicationAgent agent;

    public void activate(ResourceResolver resolver, String path) throws Exception {
        agent.execute(resolver, new ReplicationRequest(ReplicationActionType.ADD, new String[] { path }));
    }
}
