package com.acme.site.core.events;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.apache.sling.api.resource.ResourceResolver;
import org.osgi.service.component.annotations.Component;
import org.osgi.service.event.Event;
import org.osgi.service.event.EventConstants;
import org.osgi.service.event.EventHandler;

@Component(service = EventHandler.class,
    property = EventConstants.EVENT_TOPIC + "=com/day/cq/replication")
public class AssetReplicationHandler implements EventHandler {

    private ResourceResolver resolver;

    @Override
    public void handleEvent(Event event) {
        ScheduledExecutorService retries = Executors.newSingleThreadScheduledExecutor();
        retries.schedule(() -> replicate(event), 30, TimeUnit.SECONDS);
    }

    private void replicate(Event event) {
        if (resolver != null && resolver.isLive()) {
            resolver.getResource(String.valueOf(event.getProperty("path")));
        }
    }
}
