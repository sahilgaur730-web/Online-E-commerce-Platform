package com.shopkart.config.properties;

import jakarta.annotation.PostConstruct;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.EnvironmentAware;
import org.springframework.core.env.Environment;
import org.springframework.validation.annotation.Validated;

import java.util.Arrays;

/**
 * Strongly typed payment sandbox and live gateway configuration properties.
 */
@ConfigurationProperties(prefix = "payment")
@Validated
public class PaymentProperties implements EnvironmentAware {

    private boolean mockEnabled = false;
    private String sandboxKey;
    private String sandboxSecret;
    private String webhookSecret;

    private Environment environment;

    public PaymentProperties() {
    }

    @Override
    public void setEnvironment(Environment environment) {
        this.environment = environment;
    }

    @PostConstruct
    public void validateConfig() {
        if (environment != null) {
            boolean isProd = Arrays.asList(environment.getActiveProfiles()).contains("prod");
            if (isProd && !mockEnabled) {
                if (sandboxKey == null || sandboxKey.isBlank() ||
                    sandboxSecret == null || sandboxSecret.isBlank() ||
                    webhookSecret == null || webhookSecret.isBlank()) {
                    throw new IllegalStateException("Payment keys and webhook secret must be configured in production profile");
                }
            }
        }
    }

    public boolean isMockEnabled() {
        return mockEnabled;
    }

    public void setMockEnabled(boolean mockEnabled) {
        this.mockEnabled = mockEnabled;
    }

    public String getSandboxKey() {
        return sandboxKey;
    }

    public void setSandboxKey(String sandboxKey) {
        this.sandboxKey = sandboxKey;
    }

    public String getSandboxSecret() {
        return sandboxSecret;
    }

    public void setSandboxSecret(String sandboxSecret) {
        this.sandboxSecret = sandboxSecret;
    }

    public String getWebhookSecret() {
        return webhookSecret;
    }

    public void setWebhookSecret(String webhookSecret) {
        this.webhookSecret = webhookSecret;
    }
}
