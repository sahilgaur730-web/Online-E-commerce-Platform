package com.shopkart.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Configuration properties for in-memory sliding-window rate limiting on public
 * authentication and webhook ingestion endpoints.
 */
@ConfigurationProperties(prefix = "shopkart.rate-limit")
public class RateLimitProperties {

    private boolean enabled = true;
    private int windowSeconds = 60;
    private int authMaxRequests = 60;
    private int webhookMaxRequests = 120;

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public int getWindowSeconds() {
        return windowSeconds;
    }

    public void setWindowSeconds(int windowSeconds) {
        this.windowSeconds = windowSeconds;
    }

    public int getAuthMaxRequests() {
        return authMaxRequests;
    }

    public void setAuthMaxRequests(int authMaxRequests) {
        this.authMaxRequests = authMaxRequests;
    }

    public int getWebhookMaxRequests() {
        return webhookMaxRequests;
    }

    public void setWebhookMaxRequests(int webhookMaxRequests) {
        this.webhookMaxRequests = webhookMaxRequests;
    }
}
