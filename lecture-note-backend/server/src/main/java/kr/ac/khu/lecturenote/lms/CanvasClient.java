package kr.ac.khu.lecturenote.lms;

import java.net.InetAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.function.Predicate;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import kr.ac.khu.lecturenote.common.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.databind.json.JsonMapper;

/**
 * Canvas LMS REST API (https://canvas.instructure.com/doc/api/). 학생이 Canvas 계정 설정에서 만든 액세스 토큰을 쓴다.
 * 강의자료(PDF · PPT · PPTX)를 주차학습(모듈) · 공지 · 게시판(토론) · 파일 메뉴에서 모은다.
 *
 * <p>경희대처럼 게시판 · 주차학습을 LearningX(Canvas 에 LTI 로 붙은 외부 도구)로 운영하는 학교는 Canvas API 에 자료가
 * 보이지 않는다. 그래서 Canvas 토큰으로 LTI 를 한 번 실행해 LearningX 세션 토큰을 받고, LearningX 화면이 쓰는 API 로
 * 게시판 첨부와 주차학습 자료(콘텐츠 저장소 commons)도 모은다. 이 API 는 공개 문서가 없어 응답이 바뀌면 조용히 건너뛴다.
 */
public class CanvasClient {

    private static final Logger log = LoggerFactory.getLogger(CanvasClient.class);

    public record CanvasUser(long id, String name) {
    }

    public record CanvasCourse(long id, String name, String courseCode) {
    }

    /**
     * @param ref    내려받을 때 쓰는 참조. "canvas:파일id" 또는 "commons:콘텐츠id"
     * @param format pdf / pptx / ppt
     * @param source module(주차학습) / announcement(공지) / discussion(Canvas 토론) / board(LearningX 게시판) / files(파일 메뉴)
     */
    public record Material(String ref, String name, String format, long size, String updatedAt, String source,
                           String sourceTitle) {
    }

    public record Download(String name, String format, byte[] data) {
    }

    static final long MAX_BYTES = 200L * 1024 * 1024;
    private static final int MAX_PAGES = 10;
    private static final int MAX_FILE_LOOKUPS = 80;
    private static final int MAX_BOARD_PAGES = 5;
    private static final int MAX_POST_LOOKUPS = 80;
    private static final Pattern NEXT = Pattern.compile("<([^>]+)>;\\s*rel=\"next\"");
    private static final Pattern FILE_LINK = Pattern.compile("/files/(\\d+)");
    private static final Pattern OTHER_EXT = Pattern.compile(
            "\\.(docx?|hwpx?|xlsx?|zip|mp4|mov|mp3|m4a|png|jpe?g|gif|txt|c|py|java)\\s*$", Pattern.CASE_INSENSITIVE);
    private static final Pattern REF = Pattern.compile("canvas:(\\d{1,18})|commons:([0-9a-f]{8,40})");
    private static final Pattern LX_TOOL = Pattern.compile("context_external_tool_(\\d+)");
    private static final Pattern FORM = Pattern.compile("<form[^>]*\\saction=\"([^\"]+)\"", Pattern.CASE_INSENSITIVE);
    private static final Pattern INPUT = Pattern.compile("<input\\b[^>]*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern ATTR = Pattern.compile("\\s(name|value)=\"([^\"]*)\"", Pattern.CASE_INSENSITIVE);
    private static final Pattern NUMBER = Pattern.compile("\\d{1,18}");
    private static final JsonMapper JSON = JsonMapper.builder().build();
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

    /** 파일 이름과 MIME 으로 강의자료 형식을 정한다. 강의자료가 아니면 null */
    static String format(String name, String contentType) {
        String n = name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
        String ct = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT);
        if (n.endsWith(".pdf") || ct.equals("application/pdf")) {
            return "pdf";
        }
        if (n.endsWith(".pptx") || ct.contains("presentationml.presentation")) {
            return "pptx";
        }
        if (n.endsWith(".ppt") || ct.equals("application/vnd.ms-powerpoint")) {
            return "ppt";
        }
        return null;
    }

    public String baseUrl() {
        return base.toString();
    }

    // ------------------------------------------------------------ Canvas API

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

    /**
     * 과목의 강의자료를 주차학습 → 공지 → 게시판 → 파일 메뉴 순서로 모은다. 같은 파일은 처음 찾은 곳으로 한 번만.
     * LearningX 를 쓰는 과목이면 LearningX 주차학습과 게시판도 본다.
     */
    public List<Material> materials(long courseId) {
        Map<String, Material> found = new LinkedHashMap<>();
        int[] lookups = {0};

        // 1) 주차학습: Canvas 모듈 안의 File 항목
        for (Map<String, Object> mod : optionalAll("/api/v1/courses/" + courseId + "/modules?include%5B%5D=items&per_page=50")) {
            for (Map<String, Object> item : maps(mod.get("items"))) {
                if ("File".equals(item.get("type")) && item.get("content_id") != null) {
                    long id = num(item.get("content_id"));
                    String title = str(mod.get("name")) + " > " + str(item.get("title"));
                    // 제목에 다른 확장자(.docx, .mp4 …)가 보이면 파일 정보를 묻지 않는다. 확장자가 없으면 물어서 판단한다
                    if (!found.containsKey("canvas:" + id) && !OTHER_EXT.matcher(str(item.get("title"))).find()) {
                        fileInfo(courseId, id, lookups).ifPresent(f -> add(found, canvasFile(f, "module", title)));
                    }
                }
            }
        }
        // 2) 공지, 3) 게시판(토론): 첨부파일 + 본문에 걸린 파일 링크
        collectPosts(courseId, "/api/v1/announcements?context_codes%5B%5D=course_" + courseId
                + "&start_date=2000-01-01&end_date=2100-01-01&per_page=50", "announcement", found, lookups);
        collectPosts(courseId, "/api/v1/courses/" + courseId + "/discussion_topics?per_page=50", "discussion", found, lookups);
        // 4) LearningX 주차학습 · 게시판
        learningX(courseId, found);
        // 5) 파일 메뉴 (학생에게 숨겨진 과목이 많아 401/403 은 건너뛴다)
        for (Map<String, Object> f : optionalAll("/api/v1/courses/" + courseId + "/files?content_types%5B%5D=application/pdf"
                + "&content_types%5B%5D=application/vnd.ms-powerpoint"
                + "&content_types%5B%5D=application/vnd.openxmlformats-officedocument.presentationml.presentation"
                + "&per_page=100&sort=updated_at&order=desc")) {
            add(found, canvasFile(f, "files", "파일"));
        }
        return new ArrayList<>(found.values());
    }

    /** ref("canvas:123" 또는 "commons:abc…")가 가리키는 강의자료를 내려받는다 */
    public Download download(String ref) {
        Matcher m = REF.matcher(ref == null ? "" : ref.trim());
        if (!m.matches()) {
            throw ApiException.badRequest("invalid material reference: " + ref);
        }
        return m.group(1) != null ? downloadCanvas(Long.parseLong(m.group(1))) : downloadCommons(m.group(2));
    }

    /** Canvas 는 서명된 주소로 다른 호스트(파일 저장소)로 보내므로 리다이렉트를 직접 따라간다 */
    private Download downloadCanvas(long fileId) {
        Map<String, Object> f = getMap("/api/v1/files/" + fileId);
        String name = fileName(f);
        String fmt = format(name, str(f.get("content-type")));
        if (fmt == null) {
            throw ApiException.badRequest("Canvas file " + fileId + " is not a PDF/PPT/PPTX");
        }
        if (num(f.get("size")) > MAX_BYTES) {
            throw ApiException.badRequest("file is larger than 200MB");
        }
        String url = str(f.get("url"));
        if (url.isEmpty()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Canvas did not give a download address (file locked?)");
        }
        return new Download(name, fmt, fetchBytes(base.resolve(url)).getBody());
    }

    /** LearningX 주차학습 자료는 콘텐츠 저장소(commons)에 있고, 콘텐츠 id 로 내려받는다 (Canvas 토큰은 보내지 않는다) */
    private Download downloadCommons(String contentId) {
        URI u = commonsBase().resolve("/index.php?module=xn_media_content2013&act=dispXn_media_content2013DownloadContent"
                + "&content_id=" + contentId);
        ResponseEntity<byte[]> r = fetchBytes(u);
        String name = Optional.ofNullable(r.getHeaders().getContentDisposition().getFilename()).orElse(contentId);
        String fmt = format(name, null);
        if (fmt == null) {
            throw ApiException.badRequest("commons content " + contentId + " is not a PDF/PPT/PPTX");
        }
        return new Download(name, fmt, r.getBody());
    }

    // ------------------------------------------------------------ LearningX

    /** LearningX 가 없거나 응답이 예상과 다르면 아무것도 더하지 않는다 */
    private void learningX(long courseId, Map<String, Material> found) {
        String lx;
        try {
            lx = learningXToken(courseId);
        } catch (RuntimeException e) {
            log.info("LearningX session unavailable for course {}: {}", courseId, e.getMessage());
            return;
        }
        if (lx == null) {
            return;
        }
        try {
            learningXWeeks(courseId, lx, found);
        } catch (RuntimeException e) {
            log.info("LearningX weeks failed for course {}: {}", courseId, e.getMessage());
        }
        try {
            learningXBoards(courseId, lx, found);
        } catch (RuntimeException e) {
            log.info("LearningX boards failed for course {}: {}", courseId, e.getMessage());
        }
    }

    /**
     * 과목 메뉴에서 LearningX 도구(주차학습 · 게시판)를 찾아 LTI 로 실행하고, 그 응답 쿠키의 xn_api_token 을 돌려준다.
     * Canvas sessionless_launch → 일회용 주소 → LTI 자동 제출 폼 → 폼 POST 순서다. 모두 Canvas 와 같은 호스트에서만 따른다.
     */
    String learningXToken(long courseId) {
        String tool = null;
        for (Map<String, Object> tab : optionalAll("/api/v1/courses/" + courseId + "/tabs")) {
            Matcher m = LX_TOOL.matcher(str(tab.get("id")));
            String label = str(tab.get("label"));
            if (m.matches() && (label.contains("주차학습") || label.contains("게시판")
                    || label.toLowerCase(Locale.ROOT).contains("learningx"))) {
                tool = m.group(1);
                break;
            }
        }
        if (tool == null) {
            return null;
        }
        Map<String, Object> launch = getMap("/api/v1/courses/" + courseId + "/external_tools/sessionless_launch?id=" + tool);
        Map<String, String> jar = new LinkedHashMap<>();
        URI u = base.resolve(str(launch.get("url")));
        String html = null;
        for (int hop = 0; hop < 5 && html == null; hop++) {
            requireSameHost(u);
            URI cur = u;
            ResponseEntity<String> r = call(() -> http.get().uri(cur).headers(h -> cookies(h, jar)).retrieve()
                    .toEntity(String.class));
            keepCookies(r.getHeaders(), jar);
            if (r.getStatusCode().is3xxRedirection() && r.getHeaders().getLocation() != null) {
                u = u.resolve(r.getHeaders().getLocation());
            } else {
                html = str(r.getBody());
            }
        }
        Matcher form = FORM.matcher(html == null ? "" : html);
        if (!form.find()) {
            return jar.get("xn_api_token");
        }
        URI action = u.resolve(unescape(form.group(1)));
        requireSameHost(action);
        MultiValueMap<String, String> fields = new LinkedMultiValueMap<>();
        Matcher in = INPUT.matcher(html);
        while (in.find()) {
            String name = null;
            String value = "";
            Matcher a = ATTR.matcher(in.group());
            while (a.find()) {
                if (a.group(1).equalsIgnoreCase("name")) {
                    name = unescape(a.group(2));
                } else {
                    value = unescape(a.group(2));
                }
            }
            if (name != null) {
                fields.add(name, value);
            }
        }
        ResponseEntity<String> r = call(() -> http.post().uri(action).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .headers(h -> cookies(h, jar)).body(fields).retrieve().toEntity(String.class));
        keepCookies(r.getHeaders(), jar);
        return jar.get("xn_api_token");
    }

    /** 주차학습: 각 주의 항목 중 콘텐츠 저장소의 파일(content_type=file)을 모은다 */
    private void learningXWeeks(long courseId, String lx, Map<String, Material> found) {
        Object body = lxGet(lx, "/courses/" + courseId + "/modules?include_detail=true");
        String commonsHost = commonsBase().getHost();
        for (Map<String, Object> week : maps(body)) {
            for (Map<String, Object> item : maps(week.get("module_items"))) {
                Map<String, Object> cd = map(item.get("content_data"));
                Map<String, Object> content = map(cd.get("item_content_data"));
                if (!"commons".equals(cd.get("item_content_type")) || !"file".equals(content.get("content_type"))) {
                    continue;
                }
                String ref = "commons:" + str(content.get("content_id"));
                String fileName = str(content.get("file_name"));
                String fmt = format(fileName, null);
                // 다른 호스트의 콘텐츠는 내려받을 주소를 확인할 수 없으므로 목록에 넣지 않는다
                if (fmt == null || !REF.matcher(ref).matches() || !commonsHost.equalsIgnoreCase(host(content.get("view_url")))) {
                    continue;
                }
                add(found, new Material(ref, fileName, fmt, num(content.get("total_file_size")),
                        str(content.get("updated_at")), "module", str(week.get("title")) + " > " + str(item.get("title"))));
            }
        }
    }

    /** 게시판: 첨부가 있는 글만 열어 첨부를 모은다. 첨부는 Canvas 파일이라 Canvas 로 내려받는다 */
    private void learningXBoards(long courseId, String lx, Map<String, Material> found) {
        int lookups = 0;
        for (Map<String, Object> board : maps(lxGet(lx, "/learningx_board/courses/" + courseId + "/boards"))) {
            long boardId = num(board.get("id"));
            String boardTitle = str(board.get("title"));
            for (int page = 1; page <= MAX_BOARD_PAGES; page++) {
                Map<String, Object> list = map(lxGet(lx, "/learningx_board/courses/" + courseId + "/boards/" + boardId
                        + "/posts?page=" + page));
                for (Map<String, Object> post : maps(list.get("items"))) {
                    if (num(post.get("attachment_count")) <= 0 || lookups++ >= MAX_POST_LOOKUPS) {
                        continue;
                    }
                    Map<String, Object> detail = map(lxGet(lx, "/learningx_board/courses/" + courseId + "/boards/" + boardId
                            + "/posts/" + num(post.get("id"))));
                    for (Map<String, Object> att : maps(detail.get("attachments"))) {
                        long fileId = num(att.get("canvas_file_id"));
                        String name = str(att.get("filename"));
                        String fmt = format(name, null);
                        if (fileId > 0 && fmt != null) {
                            add(found, new Material("canvas:" + fileId, name, fmt, num(att.get("filesize")),
                                    str(post.get("updated_at")), "board", boardTitle + " > " + str(post.get("title"))));
                        }
                    }
                }
                if (page >= num(map(list.get("pagination")).get("last_page"))) {
                    break;
                }
            }
        }
    }

    private Object lxGet(String lx, String path) {
        URI u = base.resolve("/learningx/api/v1" + path);
        String body = call(() -> http.get().uri(u).headers(h -> {
            h.setBearerAuth(lx);
            h.set("Accept", "application/json");
        }).retrieve().body(String.class));
        return body == null || body.isBlank() ? null : JSON.readValue(body, Object.class);
    }

    /** LearningX 콘텐츠 저장소. 경희대는 khcanvas.khu.ac.kr → commons.khu.ac.kr */
    private URI commonsBase() {
        String host = base.getHost();
        int dot = host.indexOf('.');
        String parent = dot > 0 && host.indexOf('.', dot + 1) > 0 ? host.substring(dot + 1) : host;
        URI u = URI.create("https://commons." + parent);
        if (!guard.test(u)) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "content storage is not a public https address");
        }
        return u;
    }

    private void requireSameHost(URI u) {
        if (!sameHost(u)) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "LearningX launch left the Canvas host");
        }
    }

    private static String host(Object url) {
        try {
            return str(URI.create(str(url)).getHost());
        } catch (IllegalArgumentException e) {
            return "";
        }
    }

    private static void cookies(HttpHeaders h, Map<String, String> jar) {
        if (!jar.isEmpty()) {
            h.set(HttpHeaders.COOKIE, String.join("; ",
                    jar.entrySet().stream().map(e -> e.getKey() + "=" + e.getValue()).toList()));
        }
    }

    private static void keepCookies(HttpHeaders h, Map<String, String> jar) {
        for (String c : h.getOrEmpty(HttpHeaders.SET_COOKIE)) {
            String kv = c.split(";", 2)[0];
            int i = kv.indexOf('=');
            if (i > 0) {
                jar.put(kv.substring(0, i).trim(), kv.substring(i + 1).trim());
            }
        }
        jar.computeIfPresent("xn_api_token", (k, v) -> URLDecoder.decode(v, StandardCharsets.UTF_8));
    }

    private static String unescape(String s) {
        return s.replace("&quot;", "\"").replace("&#39;", "'").replace("&#x27;", "'").replace("&lt;", "<")
                .replace("&gt;", ">").replace("&amp;", "&");
    }

    // ------------------------------------------------------------ helpers

    private void collectPosts(long courseId, String path, String source, Map<String, Material> found, int[] lookups) {
        for (Map<String, Object> post : optionalAll(path)) {
            String title = str(post.get("title"));
            for (Map<String, Object> att : maps(post.get("attachments"))) {
                add(found, canvasFile(att, source, title));
            }
            Matcher m = FILE_LINK.matcher(str(post.get("message")));
            while (m.find()) {
                long id = Long.parseLong(m.group(1));
                if (!found.containsKey("canvas:" + id)) {
                    fileInfo(courseId, id, lookups).ifPresent(f -> add(found, canvasFile(f, source, title)));
                }
            }
        }
    }

    private Optional<Map<String, Object>> fileInfo(long courseId, long fileId, int[] lookups) {
        if (lookups[0]++ >= MAX_FILE_LOOKUPS) {
            return Optional.empty();
        }
        try {
            return Optional.of(getMap("/api/v1/courses/" + courseId + "/files/" + fileId));
        } catch (ApiException e) {
            return Optional.empty();   // 잠긴 파일 등
        }
    }

    private static void add(Map<String, Material> found, Material m) {
        if (m != null) {
            found.putIfAbsent(m.ref(), m);
        }
    }

    /** Canvas 파일 정보 → 강의자료. 강의자료 형식이 아니면 null */
    private static Material canvasFile(Map<String, Object> f, String source, String title) {
        String name = fileName(f);
        String fmt = format(name, str(f.get("content-type")));
        if (fmt == null || num(f.get("id")) <= 0) {
            return null;
        }
        return new Material("canvas:" + num(f.get("id")), name, fmt, num(f.get("size")), str(f.get("updated_at")),
                source, title);
    }

    private static String fileName(Map<String, Object> f) {
        String name = str(f.get("display_name"));
        return name.isEmpty() ? str(f.get("filename")) : name;
    }

    /** 리다이렉트를 직접 따라가며 내려받는다. 토큰은 Canvas 호스트에만 붙는다 */
    private ResponseEntity<byte[]> fetchBytes(URI start) {
        URI u = start;
        for (int hop = 0; hop < 6; hop++) {
            if (!guard.test(u)) {
                throw new ApiException(HttpStatus.BAD_GATEWAY, "download redirected to a non-public address");
            }
            URI target = u;
            ResponseEntity<byte[]> r = call(() -> http.get().uri(target).headers(h -> auth(h, target)).retrieve()
                    .toEntity(byte[].class));
            if (r.getStatusCode().is3xxRedirection() && r.getHeaders().getLocation() != null) {
                u = u.resolve(r.getHeaders().getLocation());
                continue;
            }
            byte[] body = r.getBody() == null ? new byte[0] : r.getBody();
            if (body.length > MAX_BYTES) {
                throw ApiException.badRequest("file is larger than 200MB");
            }
            return ResponseEntity.status(r.getStatusCode()).headers(r.getHeaders()).body(body);
        }
        throw new ApiException(HttpStatus.BAD_GATEWAY, "too many redirects while downloading");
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

    private static <T> T call(Supplier<T> s) {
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
            // 예: 경희대 e-campus.khu.ac.kr 은 화면용 포털이라 /api/v1 에 419 를 준다. API 는 khcanvas.khu.ac.kr
            String ct = e.getResponseHeaders() == null ? "" : String.valueOf(e.getResponseHeaders().getContentType());
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Canvas error " + e.getStatusCode().value()
                    + (ct.contains("html") ? " (HTML 응답: 이 주소가 Canvas API 주소가 아닐 수 있다)" : ""));
        } catch (RestClientException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Canvas is unreachable: " + e.getMessage());
        }
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> maps(Object o) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (o instanceof List<?> list) {
            for (Object e : list) {
                if (e instanceof Map<?, ?> m) {
                    out.add((Map<String, Object>) m);
                }
            }
        }
        return out;
    }

    /** 객체이거나, LearningX 처럼 JSON 문자열로 한 번 더 싸인 객체를 Map 으로 */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object o) {
        if (o instanceof Map<?, ?> m) {
            return (Map<String, Object>) m;
        }
        if (o instanceof String s && s.trim().startsWith("{")) {
            try {
                return JSON.readValue(s, Map.class);
            } catch (RuntimeException e) {
                return Map.of();
            }
        }
        return Map.of();
    }

    private static String str(Object o) {
        return o == null ? "" : o.toString();
    }

    private static long num(Object o) {
        if (o instanceof Number n) {
            return n.longValue();
        }
        String s = o == null ? "" : o.toString().trim();
        return NUMBER.matcher(s).matches() ? Long.parseLong(s) : 0;   // canvas-string-ids 로 id 가 문자열일 수 있다
    }
}
