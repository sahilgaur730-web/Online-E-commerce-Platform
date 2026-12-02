package com.shopkart.config.properties;

import jakarta.annotation.PostConstruct;
import jakarta.validation.constraints.NotBlank;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.EnvironmentAware;
import org.springframework.core.env.Environment;
import org.springframework.validation.annotation.Validated;

import java.util.List;
import java.util.Locale;

/**
 * Strongly typed JWT security configuration properties with startup entropy
 * and placeholder validation.
 */
@ConfigurationProperties(prefix = "jwt")
@Validated
public class JwtProperties implements EnvironmentAware {

    private static final int MIN_SECRET_LENGTH = 32;
    private static final int MIN_DISTINCT_CHARACTERS = 12;
    private static final List<String> PLACEHOLDER_MARKERS = List.of(
            "<your-", "changeme", "change-me", "change_me", "placeholder", "example",
            "dummy", "default-secret", "your_secret", "yoursecrethere"
    );

    @NotBlank(message = "jwt.secret must not be blank")
    private String secret;

    private long expirationMs = 86400000L;

    private Environment environment;

    @Override
    public void setEnvironment(Environment environment) {
        this.environment = environment;
    }

    @PostConstruct
    public void validateEntropy() {
        if (secret == null || secret.trim().length() < MIN_SECRET_LENGTH) {
            throw new IllegalStateException("JWT signing key must be at least 32 characters (256-bit) and non-whitespace");
        }

        String trimmed = secret.trim();
        long distinctChars = trimmed.chars().distinct().count();
        if (distinctChars < MIN_DISTINCT_CHARACTERS) {
            throw new IllegalStateException(
                    "JWT signing key has insufficient entropy (must contain at least "
                            + MIN_DISTINCT_CHARACTERS + " distinct characters)");
        }

        String lower = trimmed.toLowerCase(Locale.ROOT);
        for (String marker : PLACEHOLDER_MARKERS) {
            if (lower.contains(marker)) {
                throw new IllegalStateException(
                        "JWT signing key must not use placeholder or default values (" + marker + ")");
            }
        }

        boolean isProd = environment != null && environment.matchesProfiles("prod");
        boolean isDev = environment != null && environment.matchesProfiles("dev");
        boolean isTest = environment != null && environment.matchesProfiles("test");
        if (isProd || (!isDev && !isTest)) {
            if (lower.contains("test-secret") || lower.contains("shopkartdevsecret")) {
                throw new IllegalStateException(
                        "JWT signing key must not use development or test secrets in non-dev environments");
            }
        }
    }

    public String getSecret() {
        return secret;
    }

    public void setSecret(String secret) {
        this.secret = secret;
    }

    public long getExpirationMs() {
        return expirationMs;
    }

    public void setExpirationMs(long expirationMs) {
        this.expirationMs = expirationMs;
    }
}
