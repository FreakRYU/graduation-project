package kr.ac.khu.lecturenote.lms;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.headerDoesNotExist;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.net.URI;
import java.util.List;
import kr.ac.khu.lecturenote.common.ApiException;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

class CanvasClientTest {

    private static final String BASE = "https://canvas.test";
    private final RestClient.Builder builder = RestClient.builder();
    private final MockRestServiceServer canvas = MockRestServiceServer.bindTo(builder).ignoreExpectOrder(true).build();

    private CanvasClient client() {
        return client("canvas.test/courses/9");
    }

    private CanvasClient client(String base) {
        return new CanvasClient(builder.build(), base, "tok", u -> u.getScheme().equals("https"));
    }

    private void json(String path, String body) {
        json(BASE, path, body);
    }

    private void json(String base, String path, String body) {
        canvas.expect(requestTo(base + path)).andExpect(header("Authorization", "Bearer tok"))
                .andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
    }

    private void lx(String base, String path, String body) {
        canvas.expect(requestTo(base + "/learningx/api/v1" + path)).andExpect(header("Authorization", "Bearer lx=1"))
                .andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
    }

    @Test
    void normalizesBaseUrl() {
        assertEquals("https://e-campus.khu.ac.kr", CanvasClient.normalizeBaseUrl(" e-campus.khu.ac.kr/courses/1 "));
        assertThrows(ApiException.class, () -> CanvasClient.normalizeBaseUrl(""));
        assertEquals(false, CanvasClient.isPublicHttps(URI.create("https://127.0.0.1")));
        assertEquals(false, CanvasClient.isPublicHttps(URI.create("http://example.com")));
    }

    @Test
    void formatsFromNameOrMime() {
        assertEquals("pdf", CanvasClient.format("a.PDF", null));
        assertEquals("pptx", CanvasClient.format("x", "application/vnd.openxmlformats-officedocument.presentationml.presentation"));
        assertEquals("ppt", CanvasClient.format("REF.ppt", ""));
        assertEquals(null, CanvasClient.format("notes.zip", "application/zip"));
    }

    @Test
    void collectsMaterialsFromModulesAnnouncementsAndDiscussions() {
        json("/api/v1/courses/9/modules?include%5B%5D=items&per_page=50", """
                [{"name":"7주차","items":[
                  {"type":"File","content_id":101,"title":"Chapter 12. IO Systems.pdf"},
                  {"type":"File","content_id":102,"title":"실습.pptx"},
                  {"type":"Page","title":"읽을거리"}]}]""");
        json("/api/v1/courses/9/files/102", """
                {"id":102,"display_name":"실습.pptx","content-type":"application/vnd.openxmlformats-officedocument.presentationml.presentation","size":7}""");
        json("/api/v1/courses/9/files/101", """
                {"id":101,"display_name":"Chapter 12. IO Systems.pdf","content-type":"application/pdf","size":2048,
                 "updated_at":"2026-11-01T00:00:00Z"}""");
        json("/api/v1/announcements?context_codes%5B%5D=course_9&start_date=2000-01-01&end_date=2100-01-01&per_page=50", """
                [{"title":"중간고사 범위","message":"<a href=\\"/courses/9/files/101\\">자료</a>",
                  "attachments":[{"id":201,"display_name":"범위.pdf","content-type":"application/pdf","size":10}]}]""");
        json("/api/v1/courses/9/discussion_topics?per_page=50", """
                [{"title":"질문 게시판","message":"<a href=\\"https://canvas.test/courses/9/files/301/download\\">x</a>",
                  "attachments":[]}]""");
        json("/api/v1/courses/9/files/301", """
                {"id":301,"display_name":"풀이","content-type":"application/pdf","size":5}""");
        json("/api/v1/courses/9/tabs", "[{\"id\":\"home\",\"label\":\"홈\"}]");   // LearningX 없음
        canvas.expect(requestTo(BASE + "/api/v1/courses/9/files?content_types%5B%5D=application/pdf"
                        + "&content_types%5B%5D=application/vnd.ms-powerpoint"
                        + "&content_types%5B%5D=application/vnd.openxmlformats-officedocument.presentationml.presentation"
                        + "&per_page=100&sort=updated_at&order=desc"))
                .andRespond(withStatus(HttpStatus.FORBIDDEN));   // 파일 메뉴를 숨긴 과목

        List<CanvasClient.Material> got = client().materials(9);
        assertEquals(List.of("canvas:101", "canvas:102", "canvas:201", "canvas:301"),
                got.stream().map(CanvasClient.Material::ref).toList());
        assertEquals("module", got.get(0).source());
        assertEquals("7주차 > Chapter 12. IO Systems.pdf", got.get(0).sourceTitle());
        assertEquals("pptx", got.get(1).format());
        assertEquals("announcement", got.get(2).source());
        assertEquals("discussion", got.get(3).source());
        canvas.verify();
    }

    @Test
    void followsPaginationOnSameHostOnly() {
        canvas.expect(requestTo(BASE + "/api/v1/courses?enrollment_state=active&per_page=100"))
                .andRespond(withSuccess("[{\"id\":1,\"name\":\"운영체제\",\"course_code\":\"CSE301\"}]", MediaType.APPLICATION_JSON)
                        .header("Link", "<https://canvas.test/api/v1/courses?page=2>; rel=\"next\""));
        canvas.expect(requestTo(BASE + "/api/v1/courses?page=2"))
                .andRespond(withSuccess("[{\"id\":2,\"name\":\"신호및시스템\"},{\"id\":3}]", MediaType.APPLICATION_JSON)
                        .header("Link", "<https://evil.test/steal>; rel=\"next\""));
        List<CanvasClient.CanvasCourse> courses = client().courses();
        assertEquals(List.of("운영체제", "신호및시스템"), courses.stream().map(CanvasClient.CanvasCourse::name).toList());
        canvas.verify();
    }

    @Test
    void downloadFollowsRedirectWithoutLeakingToken() {
        json("/api/v1/files/101", """
                {"id":101,"display_name":"ch12.pdf","content-type":"application/pdf","size":9,
                 "url":"https://canvas.test/files/101/download?verifier=v"}""");
        HttpHeaders loc = new HttpHeaders();
        loc.setLocation(URI.create("https://files.example/ch12.pdf?sig=s"));
        canvas.expect(requestTo(BASE + "/files/101/download?verifier=v")).andExpect(header("Authorization", "Bearer tok"))
                .andRespond(withStatus(HttpStatus.FOUND).headers(loc));
        byte[] pdf = "%PDF-1.7".getBytes();
        canvas.expect(requestTo("https://files.example/ch12.pdf?sig=s")).andExpect(headerDoesNotExist("Authorization"))
                .andRespond(withSuccess(pdf, MediaType.APPLICATION_PDF));
        CanvasClient.Download d = client().download("canvas:101");
        assertEquals("ch12.pdf", d.name());
        assertEquals("pdf", d.format());
        assertArrayEquals(pdf, d.data());
        canvas.verify();
    }

    @Test
    void collectsLearningXWeeksAndBoardAttachments() {
        String b = "https://lms.uni.test";
        for (String p : List.of("/api/v1/courses/9/modules?include%5B%5D=items&per_page=50",
                "/api/v1/announcements?context_codes%5B%5D=course_9&start_date=2000-01-01&end_date=2100-01-01&per_page=50",
                "/api/v1/courses/9/discussion_topics?per_page=50")) {
            json(b, p, "[]");
        }
        json(b, "/api/v1/courses/9/tabs", """
                [{"id":"announcements","label":"공지"},{"id":"context_external_tool_188","label":"게시판"}]""");
        json(b, "/api/v1/courses/9/external_tools/sessionless_launch?id=188",
                "{\"url\":\"https://lms.uni.test/courses/9/external_tools/188?display=borderless&session_token=s\"}");
        canvas.expect(requestTo(b + "/courses/9/external_tools/188?display=borderless&session_token=s"))
                .andRespond(withSuccess("""
                        <form action="https://lms.uni.test/learningx/lti/learningx_board/boards?a=1&amp;b=2" method="POST">
                        <input type="hidden" name="oauth_signature" value="x&amp;y"><input name="lti_version" value="LTI-1p0"></form>""",
                        MediaType.TEXT_HTML));
        HttpHeaders cookies = new HttpHeaders();
        cookies.add(HttpHeaders.SET_COOKIE, "xn_api_token=lx%3D1; path=/");
        canvas.expect(requestTo(b + "/learningx/lti/learningx_board/boards?a=1&b=2"))
                .andExpect(headerDoesNotExist("Authorization"))
                .andRespond(withSuccess("<html></html>", MediaType.TEXT_HTML).headers(cookies));
        lx(b, "/courses/9/modules?include_detail=true", """
                [{"title":"1주차","module_items":[
                  {"title":"강의자료-Intro","content_data":{"item_content_type":"commons","item_content_data":
                    "{\\"content_id\\":\\"6a938599b629f\\",\\"content_type\\":\\"file\\",\\"file_name\\":\\"SS-00-Intro.pptx\\",\\"view_url\\":\\"https://commons.uni.test/em/6a938599b629f\\"}"}},
                  {"title":"동영상","content_data":{"item_content_type":"commons","item_content_data":
                    "{\\"content_id\\":\\"6a729aa944a41\\",\\"content_type\\":\\"everlec\\",\\"view_url\\":\\"https://commons.uni.test/em/6a729aa944a41\\"}"}},
                  {"title":"남의 저장소","content_data":{"item_content_type":"commons","item_content_data":
                    "{\\"content_id\\":\\"6a00000000000\\",\\"content_type\\":\\"file\\",\\"file_name\\":\\"x.pdf\\",\\"view_url\\":\\"https://evil.test/em/6a00000000000\\"}"}}]}]""");
        lx(b, "/learningx_board/courses/9/boards", "[{\"id\":51408,\"title\":\"참고자료\"}]");
        lx(b, "/learningx_board/courses/9/boards/51408/posts?page=1", """
                {"items":[{"id":1,"title":"공지","attachment_count":0},{"id":2,"title":"Phasor","attachment_count":1,
                  "updated_at":"2026-09-01T00:00:00Z"}],"pagination":{"current_page":1,"last_page":1}}""");
        lx(b, "/learningx_board/courses/9/boards/51408/posts/2", """
                {"id":2,"attachments":[{"filename":"REF Phasor.ppt","filesize":1899008,"canvas_file_id":9681525},
                  {"filename":"풀이.hwp","filesize":3,"canvas_file_id":9681526}]}""");
        canvas.expect(requestTo(b + "/api/v1/courses/9/files?content_types%5B%5D=application/pdf"
                        + "&content_types%5B%5D=application/vnd.ms-powerpoint"
                        + "&content_types%5B%5D=application/vnd.openxmlformats-officedocument.presentationml.presentation"
                        + "&per_page=100&sort=updated_at&order=desc"))
                .andRespond(withStatus(HttpStatus.UNAUTHORIZED));

        List<CanvasClient.Material> got = client("lms.uni.test").materials(9);
        assertEquals(List.of("commons:6a938599b629f", "canvas:9681525"), got.stream().map(CanvasClient.Material::ref).toList());
        assertEquals("1주차 > 강의자료-Intro", got.get(0).sourceTitle());
        assertEquals("board", got.get(1).source());
        assertEquals("ppt", got.get(1).format());
        canvas.verify();
    }

    @Test
    void downloadsCommonsContentWithoutCanvasToken() {
        HttpHeaders h = new HttpHeaders();
        h.setContentDisposition(org.springframework.http.ContentDisposition.attachment().filename("SS-00-Intro.pptx").build());
        canvas.expect(requestTo("https://commons.uni.test/index.php?module=xn_media_content2013"
                        + "&act=dispXn_media_content2013DownloadContent&content_id=6a938599b629f"))
                .andExpect(headerDoesNotExist("Authorization"))
                .andRespond(withSuccess(new byte[] {'P', 'K'}, MediaType.APPLICATION_OCTET_STREAM).headers(h));
        CanvasClient.Download d = client("lms.uni.test").download("commons:6a938599b629f");
        assertEquals("pptx", d.format());
        assertEquals("SS-00-Intro.pptx", d.name());
        assertThrows(ApiException.class, () -> client().download("commons:../etc"));
        canvas.verify();
    }

    @Test
    void expiredTokenBecomesForbidden() {
        canvas.expect(requestTo(BASE + "/api/v1/users/self")).andRespond(withStatus(HttpStatus.UNAUTHORIZED));
        ApiException e = assertThrows(ApiException.class, () -> client().self());
        assertEquals(HttpStatus.FORBIDDEN, e.status());
    }
}
