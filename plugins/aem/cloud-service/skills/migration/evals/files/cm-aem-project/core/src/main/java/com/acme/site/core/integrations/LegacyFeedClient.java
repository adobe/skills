package com.acme.site.core.integrations;

import org.apache.http.client.config.RequestConfig;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClientBuilder;

/** Feed client carried over from AEM 6.5: it only limits the wait for a pooled connection. */
public class LegacyFeedClient {

    public CloseableHttpClient create() {
        RequestConfig config = RequestConfig.custom()
            .setConnectionRequestTimeout(5000)
            .build();
        return HttpClientBuilder.create().setDefaultRequestConfig(config).build();
    }
}
