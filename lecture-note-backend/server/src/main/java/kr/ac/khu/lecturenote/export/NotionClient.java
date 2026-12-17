package kr.ac.khu.lecturenote.export;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import kr.ac.khu.lecturenote.common.ApiException;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** 노션 공개 API (https://developers.notion.com). 사용자가 만든 내부 통합(Integration) 토큰을 쓴다. */
public class NotionClient {

    public static final String VERSION = "2022-06-28";
    private static final Pattern PAGE_ID = Pattern.compile("([0-9a-fA-F]{32})(?:[?#].*)?$");
    private static final Pattern UUID = Pattern.compile(
            "([0-9a-fA-F]{8})-([0-9a-fA-F]{4})-([0-9a-fA-F]{4})-([0-9a-fA-F]{4})-([0-9a-fA-F]{12})");
    private static final ParameterizedTypeReference<Map<String, Object>> MAP = new ParameterizedTypeReference<>() {
    };

    private final RestClient http;

    public NotionClient(RestClient.Builder builder, String apiBase, String token) {
        this.http = builder.baseUrl(apiBase)
                .defaultHeader("Authorization", "Bearer " + token)
                .defaultHeader("Notion-Version", VERSION)
                .build();
    }

    public static NotionClient create(String apiBase, String token) {
        // HttpURLConnection(SimpleClientHttpRequestFactory) 은 PATCH 를 보내지 못해 블록을 이어 붙일 수 없다
        JdkClientHttpRequestFactory rf = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(10)).build());
        rf.setReadTimeout(Duration.ofMinutes(1));
        return new NotionClient(RestClient.builder().requestFactory(rf), apiBase, token);
    }

    /** 페이지 링크(https://www.notion.so/제목-1a2b...)나 id 에서 페이지 id(대시 있는 UUID)를 꺼낸다 */
    public static String pageId(String linkOrId) {
        String s = linkOrId == null ? "" : linkOrId.trim();
        Matcher u = UUID.matcher(s);
        String hex;
        if (u.find()) {
            hex = u.group(1) + u.group(2) + u.group(3) + u.group(4) + u.group(5);
        } else {
            Matcher m = PAGE_ID.matcher(s.replace("-", ""));
            if (!m.find()) {
                throw ApiException.badRequest("Notion page link or id is required");
            }
            hex = m.group(1);
        }
        hex = hex.toLowerCase();
        return hex.substring(0, 8) + "-" + hex.substring(8, 12) + "-" + hex.substring(12, 16) + "-"
                + hex.substring(16, 20) + "-" + hex.substring(20);
    }

    /** 페이지 제목 (권한 확인 겸) */
    public String pageTitle(String pageId) {
        Map<String, Object> p = call(() -> http.get().uri("/pages/{id}", pageId).retrieve().body(MAP));
        if (p != null && p.get("properties") instanceof Map<?, ?> props) {
            for (Object v : props.values()) {
                if (v instanceof Map<?, ?> prop && "title".equals(prop.get("type")) && prop.get("title") instanceof List<?> t) {
                    StringBuilder sb = new StringBuilder();
                    for (Object o : t) {
                        if (o instanceof Map<?, ?> rt && rt.get("plain_text") != null) {
                            sb.append(rt.get("plain_text"));
                        }
                    }
                    return sb.toString();
                }
            }
        }
        return "";
    }

    /** 하위 페이지를 만들고 {id, url} 을 돌려준다 */
    public Map<String, Object> createPage(String parentPageId, String title, List<Map<String, Object>> children) {
        Map<String, Object> body = Map.of(
                "parent", Map.of("page_id", parentPageId),
                "properties", Map.of("title", Map.of("title", NotionBlocks.plain(title))),
                "children", children);
        return call(() -> http.post().uri("/pages").contentType(MediaType.APPLICATION_JSON).body(body).retrieve().body(MAP));
    }

    public void append(String blockId, List<Map<String, Object>> children) {
        call(() -> http.patch().uri("/blocks/{id}/children", blockId).contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("children", children)).retrieve().body(MAP));
    }

    /** 우리가 만들다 만 페이지를 휴지통으로. 실패해도 원래 오류를 가리지 않게 넘어간다 */
    public void trash(String pageId) {
        try {
            call(() -> http.patch().uri("/pages/{id}", pageId).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("archived", true)).retrieve().body(MAP));
        } catch (ApiException ignored) {
            // 남은 페이지는 사용자가 지울 수 있다
        }
    }

    /** 파일 올리기 (File Upload API, 20MB 이하 단일 전송). 이미지 블록에 쓸 file_upload id 를 돌려준다 */
    public String upload(String filename, String contentType, byte[] data) {
        Map<String, Object> created = call(() -> http.post().uri("/file_uploads").contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("mode", "single_part", "filename", filename, "content_type", contentType))
                .retrieve().body(MAP));
        String id = String.valueOf(created.get("id"));
        LinkedMultiValueMap<String, Object> form = new LinkedMultiValueMap<>();
        form.add("file", new org.springframework.http.HttpEntity<>(new ByteArrayResource(data) {
            @Override
            public String getFilename() {
                return filename;
            }
        }, headers(contentType)));
        call(() -> http.post().uri("/file_uploads/{id}/send", id).contentType(MediaType.MULTIPART_FORM_DATA).body(form)
                .retrieve().body(MAP));
        return id;
    }

    private static org.springframework.http.HttpHeaders headers(String contentType) {
        org.springframework.http.HttpHeaders h = new org.springframework.http.HttpHeaders();
        h.setContentType(MediaType.parseMediaType(contentType));
        return h;
    }

    /** 429(초당 3회 제한)이면 Retry-After 만큼 쉬고 다시 한다 */
    private static <T> T call(java.util.function.Supplier<T> s) {
        for (int attempt = 0; ; attempt++) {
            try {
                return s.get();
            } catch (HttpClientErrorException e) {
                if (e.getStatusCode().value() == 429 && attempt < 4) {
                    String ra = e.getResponseHeaders() == null ? null : e.getResponseHeaders().getFirst("Retry-After");
                    sleep(ra == null ? 1000L * (attempt + 1) : (long) (Double.parseDouble(ra) * 1000));
                    continue;
                }
                int code = e.getStatusCode().value();
                String msg = e.getResponseBodyAsString();
                if (code == 401) {
                    throw new ApiException(HttpStatus.FORBIDDEN, "Notion rejected the token");
                }
                if (code == 404) {
                    throw new ApiException(HttpStatus.NOT_FOUND,
                            "Notion page not found. Share the parent page with the integration (… > Connections)");
                }
                throw new ApiException(HttpStatus.BAD_GATEWAY, "Notion error " + code + ": "
                        + msg.substring(0, Math.min(400, msg.length())));
            } catch (RestClientException e) {
                throw new ApiException(HttpStatus.BAD_GATEWAY, "Notion is unreachable: " + e.getMessage());
            }
        }
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(Math.min(ms, 10_000));
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "interrupted");
        }
    }
}
