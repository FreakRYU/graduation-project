package kr.ac.khu.lecturenote.lms;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import kr.ac.khu.lecturenote.common.ApiException;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * Canvas LMS REST API (https://canvas.instructure.com/doc/api/). 학생이 Canvas 계정 설정에서 만든 액세스 토큰을 쓴다.
 * 강의자료 PDF 를 주차학습(모듈) · 공지 · 게시판(토론) · 파일 메뉴에서 모은다.
 */
public class CanvasClient {

    public record CanvasUser(long id, String name) {
    }

    public record CanvasCourse(long id, String name, String courseCode) {
    }

    /** source: module(주차학습) / announcement(공지) / discussion(게시판) / files(파일 메뉴) */
    public record CanvasPdf(long fileId, String name, long size, String updatedAt, String source, String sourceTitle) {
    }

    public record Download(String name, byte[] data) {
    }

    static final long MAX_PDF_BYTES = 200L * 1024 * 1024;
    private static final int MAX_PAGES = 10;
    private static final int MAX_FILE_LOOKUPS = 80;
    private static final Pattern NEXT = Pattern.compile("<([^>]+)>;\\s*rel=\"next\"");
    private static final Pattern FILE_LINK = Pattern.compile("/files/(\\d+)");
    private static final Pattern OTHER_EXT = Pattern.compile(
            "\\.(pptx?|docx?|hwpx?|xlsx?|zip|mp4|mov|mp3|m4a|png|jpe?g|gif|txt|c|py|java)\\s*$", Pattern.CASE_INSENSITIVE);
    private static final ParameterizedTypeReference<List<Map<String, Object>>> LIST = new ParameterizedTypeReference<>() {
    };
    private static final ParameterizedTypeReference<Map<String, Object>> MAP = new ParameterizedTypeReference<>() {
    };

    private final RestClient http;
    private final URI base;
    private final String token;
    private final Predicate<URI> guard;

    CanvasClient(RestClient http, String baseUrl, String token, Predicate<URI> guard) {
        this.http = http;
        this.base = URI.create(normalizeBaseUrl(baseUrl));
        this.token = token;
        this.guard = guard;
        if (!guard.test(base)) {
            throw ApiException.badRequest("LMS address must be a public https address");
        }
    }

    /** 운영용: 리다이렉트는 직접 따라가며(다른 호스트로는 토큰을 보내지 않는다) 공개 https 주소만 허용한다 */
    public static CanvasClient create(String baseUrl, String token) {
        HttpClient jdk = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
                .connectTimeout(Duration.ofSeconds(10)).build();
        JdkClientHttpRequestFactory rf = new JdkClientHttpRequestFactory(jdk);
        rf.setReadTimeout(Duration.ofMinutes(2));
        return new CanvasClient(RestClient.builder().requestFactory(rf).build(), baseUrl, token, CanvasClient::isPublicHttps);
    }

    /** "e-campus.khu.ac.kr" 나 "https://e-campus.khu.ac.kr/courses/1" 를 "https://e-campus.khu.ac.kr" 로 */
    public static String normalizeBaseUrl(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) {
            throw ApiException.badRequest("LMS address is empty");
        }
        if (!s.contains("://")) {
            s = "https://" + s;
        }
        URI u = URI.create(s);
        if (u.getHost() == null) {
            throw ApiException.badRequest("invalid LMS address: " + raw);
        }
        return u.getScheme().toLowerCase(Locale.ROOT) + "://" + u.getHost().toLowerCase(Locale.ROOT)
                + (u.getPort() > 0 ? ":" + u.getPort() : "");
    }

    static boolean isPublicHttps(URI u) {
        if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null) {
            return false;
        }
        try {
            for (InetAddress a : InetAddress.getAllByName(u.getHost())) {
                if (a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress()
                        || a.isMulticastAddress()) {
                    return false;
                }
            }
            return true;
        } catch (UnknownHostException e) {
            return false;
        }
    }

    public String baseUrl() {
        return base.toString();
    }

    // ------------------------------------------------------------ API

    public CanvasUser self() {
        Map<String, Object> m = getMap("/api/v1/users/self");
        return new CanvasUser(num(m.get("id")), str(m.get("name")));
    }

    public List<CanvasCourse> courses() {
        List<CanvasCourse> out = new ArrayList<>();
        for (Map<String, Object> c : getAll("/api/v1/courses?enrollment_state=active&per_page=100")) {
            if (c.get("name") != null) {   // 접근이 막힌 과목은 id 만 온다
                out.add(new CanvasCourse(num(c.get("id")), str(c.get("name")), str(c.get("course_code"))));
            }
        }
        return out;
    }

    /** 과목의 PDF 를 주차학습 → 공지 → 게시판 → 파일 메뉴 순서로 모은다. 같은 파일은 처음 찾은 곳으로 한 번만 */
    public List<CanvasPdf> pdfs(long courseId) {
        Map<Long, CanvasPdf> found = new LinkedHashMap<>();
        int[] lookups = {0};

        // 1) 주차학습: 모듈 안의 File 항목
        for (Map<String, Object> mod : optionalAll("/api/v1/courses/" + courseId + "/modules?include%5B%5D=items&per_page=50")) {
            Object items = mod.get("items");
            if (!(items instanceof List<?> list)) {
                continue;
            }
            for (Object o : list) {
                if (o instanceof Map<?, ?> item && "File".equals(item.get("type")) && item.get("content_id") != null) {
                    long id = num(item.get("content_id"));
                    String title = str(mod.get("name")) + " > " + str(item.get("title"));
                    // 제목에 다른 확장자(.pptx, .mp4 …)가 보이면 파일 정보를 묻지 않는다. 확장자가 없으면 물어서 판단한다
                    if (!found.containsKey(id) && !OTHER_EXT.matcher(str(item.get("title"))).find()) {
                        fileInfo(courseId, id, lookups).filter(CanvasClient::isPdf)
                                .ifPresent(f -> found.put(id, pdf(f, "module", title)));
                    }
                }
            }
        }
        // 2) 공지, 3) 게시판: 첨부파일 + 본문에 걸린 파일 링크
        collectPosts(courseId, "/api/v1/announcements?context_codes%5B%5D=course_" + courseId
                + "&start_date=2000-01-01&per_page=50", "announcement", found, lookups);
        collectPosts(courseId, "/api/v1/courses/" + courseId + "/discussion_topics?per_page=50", "discussion", found, lookups);
        // 4) 파일 메뉴 (학생에게 숨겨진 과목이 많아 401/403 은 건너뛴다)
        for (Map<String, Object> f : optionalAll("/api/v1/courses/" + courseId
                + "/files?content_types%5B%5D=application/pdf&per_page=100&sort=updated_at&order=desc")) {
            long id = num(f.get("id"));
            if (!found.containsKey(id) && isPdf(f)) {
                found.put(id, pdf(f, "files", "파일"));
            }
        }
        return new ArrayList<>(found.values());
    }

    /** 파일 내려받기. Canvas 는 서명된 주소로 다른 호스트(파일 저장소)로 보내므로 리다이렉트를 직접 따라간다 */
    public Download download(long fileId) {
        Map<String, Object> f = getMap("/api/v1/files/" + fileId);
        if (!isPdf(f)) {
            throw ApiException.badRequest("Canvas file " + fileId + " is not a PDF");
        }
        if (num(f.get("size")) > MAX_PDF_BYTES) {
            throw ApiException.badRequest("PDF is larger than 200MB");
        }
        String url = str(f.get("url"));
        if (url.isEmpty()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Canvas did not give a download address (file locked?)");
        }
        URI u = base.resolve(url);
        for (int hop = 0; hop < 6; hop++) {
            if (!guard.test(u)) {
                throw new ApiException(HttpStatus.BAD_GATEWAY, "Canvas redirected to a non-public address");
            }
            URI target = u;
            ResponseEntity<byte[]> r = call(() -> http.get().uri(target).headers(h -> auth(h, target)).retrieve()
                    .toEntity(byte[].class));
            if (r.getStatusCode().is3xxRedirection() && r.getHeaders().getLocation() != null) {
                u = u.resolve(r.getHeaders().getLocation());
                continue;
            }
            byte[] body = r.getBody() == null ? new byte[0] : r.getBody();
            if (body.length > MAX_PDF_BYTES) {
                throw ApiException.badRequest("PDF is larger than 200MB");
            }
            String name = str(f.get("display_name"));
            return new Download(name.isEmpty() ? str(f.get("filename")) : name, body);
        }
        throw new ApiException(HttpStatus.BAD_GATEWAY, "too many redirects while downloading from Canvas");
    }

    // ------------------------------------------------------------ helpers

    private void collectPosts(long courseId, String path, String source, Map<Long, CanvasPdf> found, int[] lookups) {
        for (Map<String, Object> post : optionalAll(path)) {
            String title = str(post.get("title"));
            if (post.get("attachments") instanceof List<?> atts) {
                for (Object o : atts) {
                    if (o instanceof Map<?, ?> a) {
                        @SuppressWarnings("unchecked")
                        Map<String, Object> att = (Map<String, Object>) a;
                        long id = num(att.get("id"));
                        if (!found.containsKey(id) && isPdf(att)) {
                            found.put(id, pdf(att, source, title));
                        }
                    }
                }
            }
            Matcher m = FILE_LINK.matcher(str(post.get("message")));
            while (m.find()) {
                long id = Long.parseLong(m.group(1));
                if (!found.containsKey(id)) {
                    fileInfo(courseId, id, lookups).filter(CanvasClient::isPdf)
                            .ifPresent(f -> found.put(id, pdf(f, source, title)));
                }
            }
        }
    }

    private java.util.Optional<Map<String, Object>> fileInfo(long courseId, long fileId, int[] lookups) {
        if (lookups[0]++ >= MAX_FILE_LOOKUPS) {
            return java.util.Optional.empty();
        }
        try {
            return java.util.Optional.of(getMap("/api/v1/courses/" + courseId + "/files/" + fileId));
        } catch (ApiException e) {
            return java.util.Optional.empty();   // 잠긴 파일 등
        }
    }

    private static CanvasPdf pdf(Map<String, Object> f, String source, String title) {
        String name = str(f.get("display_name"));
        return new CanvasPdf(num(f.get("id")), name.isEmpty() ? str(f.get("filename")) : name, num(f.get("size")),
                str(f.get("updated_at")), source, title);
    }

    static boolean isPdf(Map<String, ?> f) {
        String name = (str(f.get("display_name")) + " " + str(f.get("filename"))).toLowerCase(Locale.ROOT);
        return "application/pdf".equalsIgnoreCase(str(f.get("content-type"))) || name.contains(".pdf");
    }

    private Map<String, Object> getMap(String path) {
        URI u = base.resolve(path);
        Map<String, Object> m = call(() -> http.get().uri(u).headers(h -> auth(h, u)).retrieve().body(MAP));
        return m == null ? Map.of() : m;
    }

    /** Link: <...>; rel="next" 를 따라 최대 MAX_PAGES 쪽까지 */
    private List<Map<String, Object>> getAll(String path) {
        List<Map<String, Object>> out = new ArrayList<>();
        URI u = base.resolve(path);
        for (int i = 0; i < MAX_PAGES && u != null; i++) {
            URI cur = u;
            ResponseEntity<List<Map<String, Object>>> r = call(() -> http.get().uri(cur).headers(h -> auth(h, cur))
                    .retrieve().toEntity(LIST));
            if (r.getBody() != null) {
                out.addAll(r.getBody());
            }
            u = null;
            String link = r.getHeaders().getFirst("Link");
            if (link != null) {
                Matcher m = NEXT.matcher(link);
                if (m.find()) {
                    URI next = URI.create(m.group(1));
                    u = sameHost(next) ? next : null;   // 다음 쪽 주소가 다른 호스트를 가리키면 따라가지 않는다
                }
            }
        }
        return out;
    }

    /** 학생에게 막힌 메뉴(401/403/404)는 빈 목록 */
    private List<Map<String, Object>> optionalAll(String path) {
        try {
            return getAll(path);
        } catch (ApiException e) {
            if (e.status() == HttpStatus.FORBIDDEN || e.status() == HttpStatus.NOT_FOUND) {
                return List.of();
            }
            throw e;
        }
    }

    private void auth(HttpHeaders h, URI target) {
        if (sameHost(target)) {
            h.setBearerAuth(token);
        }
        h.set("Accept", "application/json+canvas-string-ids, application/json, */*");
    }

    private boolean sameHost(URI u) {
        return base.getHost().equalsIgnoreCase(u.getHost()) && base.getScheme().equalsIgnoreCase(u.getScheme());
    }

    private static <T> T call(java.util.function.Supplier<T> s) {
        try {
            return s.get();
        } catch (HttpClientErrorException e) {
            HttpStatus st = HttpStatus.resolve(e.getStatusCode().value());
            if (st == HttpStatus.UNAUTHORIZED) {
                throw new ApiException(HttpStatus.FORBIDDEN, "Canvas rejected the token (expired or revoked?)");
            }
            if (st == HttpStatus.FORBIDDEN || st == HttpStatus.NOT_FOUND) {
                throw new ApiException(st, "Canvas: " + st.getReasonPhrase());
            }
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Canvas error " + e.getStatusCode().value());
        } catch (RestClientException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Canvas is unreachable: " + e.getMessage());
        }
    }

    private static String str(Object o) {
        return o == null ? "" : o.toString();
    }

    private static long num(Object o) {
        if (o instanceof Number n) {
            return n.longValue();
        }
        try {
            return o == null ? 0 : Long.parseLong(o.toString());   // canvas-string-ids 로 id 가 문자열일 수 있다
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
