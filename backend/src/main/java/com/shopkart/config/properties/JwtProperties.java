package com.shopkart.config.properties;

import jakarta.annotation.PostConstruct;
import jakarta.validation.constraints.NotBlank;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * Strongly typed JWT security configuration properties.
 */
@ConfigurationProperties(prefix = "jwt")
@Validated
public class JwtProperties {

    @NotBlank(message = "jwt.secret must not be blank")
    private String secret;

    private long expirationMs = 86400000L;

    @PostConstruct
    public void validateEntropy() {
        if (secret == null || secret.trim().length() < 32) {
            throw new IllegalStateException("JWT signing key must be at least 32 characters (256-bit) and non-whitespace");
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
