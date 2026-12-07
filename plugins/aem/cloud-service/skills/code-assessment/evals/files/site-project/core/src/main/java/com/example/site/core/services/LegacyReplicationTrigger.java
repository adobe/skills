package com.example.site.core.services;

import org.apache.sling.api.resource.ResourceResolver;
import org.apache.sling.replication.agent.api.ReplicationAgent;
import org.apache.sling.replication.agent.api.ReplicationResult;
import org.osgi.service.component.annotations.Component;
import org.osgi.service.component.annotations.Reference;

@Component(service = LegacyReplicationTrigger.class)
public class LegacyReplicationTrigger {

    @Reference
    private ReplicationAgent agent;

    public boolean push(ResourceResolver resolver, String path) throws Exception {
        ReplicationResult result = agent.replicate(resolver, "ADD", path);
        return result.isSuccessful();
    }
}
