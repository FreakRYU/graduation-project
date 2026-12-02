package kr.ac.khu.lecturenote.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app")
public record AppProperties(String storageRoot, Jwt jwt, Worker worker, String publicBaseUrl, Integrations integrations) {

    public record Jwt(String secret, long ttlHours) {
    }

    public record Worker(String baseUrl, String internalToken) {
    }

    /**
     * @param secret      연동 토큰 암호화·이미지 주소 서명 키. 비우면 jwt.secret 에서 만든다
     * @param notionApi   노션 API 주소 (테스트에서 바꾼다)
     */
    public record Integrations(String secret, String notionApi) {
    }

    public String publicBaseUrl() {
        return publicBaseUrl == null || publicBaseUrl.isBlank() ? "http://localhost:8080" : publicBaseUrl.replaceAll("/+$", "");
    }

    public Integrations integrations() {
        return integrations == null ? new Integrations(null, null) : integrations;
    }
}
