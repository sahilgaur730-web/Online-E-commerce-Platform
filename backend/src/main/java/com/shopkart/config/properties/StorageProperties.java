package com.shopkart.config.properties;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * Strongly typed file storage configuration properties.
 */
@ConfigurationProperties(prefix = "upload")
@Validated
public class StorageProperties {

    private String dir = "uploads";

    public String getDir() {
        return dir;
    }

    public void setDir(String dir) {
        this.dir = dir;
    }
}
