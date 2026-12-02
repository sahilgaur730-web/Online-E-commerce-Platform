package com.shopkart.config.properties;

import jakarta.annotation.PostConstruct;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.EnvironmentAware;
import org.springframework.core.env.Environment;
import org.springframework.validation.annotation.Validated;

import java.util.List;
import java.util.Locale;

/**
 * Strongly typed payment sandbox and live gateway configuration properties.
 */
@ConfigurationProperties(prefix = "payment")
@Validated
public class PaymentProperties implements EnvironmentAware {

    private static final int MIN_PROD_SECRET_LENGTH = 16;
    private static final List<String> PLACEHOLDER_MARKERS = List.of(
            "<your-", "changeme", "change-me", "change_me", "placeholder", "example", "dummy",
            "rzp_test_placeholder", "test-secret", "test_secret_", "whsec_test_", "yoursecrethere"
    );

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
            boolean isProd = environment.matchesProfiles("prod");
            if (isProd) {
                if (mockEnabled) {
                    throw new IllegalStateException("Payment mock mode must not be enabled in production profile");
                }
                if (isMissingOrWeakOrPlaceholder(sandboxKey)
                        || sandboxKey.trim().toLowerCase(Locale.ROOT).startsWith("rzp_test_")
                        || isMissingOrWeakOrPlaceholder(sandboxSecret)
                        || isMissingOrWeakOrPlaceholder(webhookSecret)) {
                    throw new IllegalStateException(
                            "Valid non-placeholder payment keys and webhook secret must be configured in production profile");
                }
            }
        }
    }

    private static boolean isMissingOrWeakOrPlaceholder(String value) {
        if (value == null || value.isBlank()) {
            return true;
        }
        String trimmed = value.trim();
        if (trimmed.length() < MIN_PROD_SECRET_LENGTH) {
            return true;
        }
        String lower = trimmed.toLowerCase(Locale.ROOT);
        for (String marker : PLACEHOLDER_MARKERS) {
            if (lower.contains(marker)) {
                return true;
            }
        }
        return false;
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
