package com.example.site.core.services;

import org.apache.sling.api.resource.ResourceResolver;
import org.apache.sling.replication.agent.ReplicationAgent;
import org.apache.sling.replication.agent.ReplicationAgentException;
import org.apache.sling.replication.communication.ReplicationActionType;
import org.apache.sling.replication.communication.ReplicationRequest;
import org.apache.sling.replication.communication.ReplicationResponse;
import org.osgi.service.component.annotations.Component;
import org.osgi.service.component.annotations.Reference;

@Component(service = LegacyReplicationTrigger.class)
public class LegacyReplicationTrigger {

    @Reference
    private ReplicationAgent agent;

    public boolean push(ResourceResolver resolver, String path) throws ReplicationAgentException {
        ReplicationResponse response = agent.execute(resolver,
                new ReplicationRequest(ReplicationActionType.ADD, new String[] { path }));
        return response.isSuccessful();
    }
}
