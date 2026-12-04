package com.example.replication;

import org.apache.sling.api.resource.ResourceResolver;
import org.apache.sling.replication.agent.api.ReplicationAgent;

// Sling Replication Agent API is not in the Cloud Service SDK — must be flagged.
public class LegacySlingReplicationAgent {
    private ReplicationAgent agent;

    public void activate(ResourceResolver resolver, String path) { }
}
