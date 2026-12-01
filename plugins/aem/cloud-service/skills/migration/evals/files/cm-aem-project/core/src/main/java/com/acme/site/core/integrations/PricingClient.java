package com.acme.site.core.integrations;

import org.apache.http.client.config.RequestConfig;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClientBuilder;

/** Prices service client: connect and socket timeouts are set. */
public class PricingClient {

    public CloseableHttpClient create() {
        RequestConfig config = RequestConfig.custom()
            .setConnectTimeout(5000)
            .setSocketTimeout(10000)
            .build();
        return HttpClientBuilder.create().setDefaultRequestConfig(config).build();
    }
}
