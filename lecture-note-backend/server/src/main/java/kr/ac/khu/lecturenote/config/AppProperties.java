package kr.ac.khu.lecturenote.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app")
public record AppProperties(String storageRoot, Jwt jwt, Worker worker) {

    public record Jwt(String secret, long ttlHours) {
    }

    public record Worker(String baseUrl, String internalToken) {
    }
}
