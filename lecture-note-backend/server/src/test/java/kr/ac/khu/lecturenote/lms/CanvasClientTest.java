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
        return new CanvasClient(builder.build(), "canvas.test/courses/9", "tok", u -> u.getScheme().equals("https"));
    }

    private void json(String path, String body) {
        canvas.expect(requestTo(BASE + path)).andExpect(header("Authorization", "Bearer tok"))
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
    void collectsPdfsFromModulesAnnouncementsAndDiscussions() {
        json("/api/v1/courses/9/modules?include%5B%5D=items&per_page=50", """
                [{"name":"7주차","items":[
                  {"type":"File","content_id":101,"title":"Chapter 12. IO Systems.pdf"},
                  {"type":"File","content_id":102,"title":"실습.pptx"},
                  {"type":"Page","title":"읽을거리"}]}]""");
        json("/api/v1/courses/9/files/101", """
                {"id":101,"display_name":"Chapter 12. IO Systems.pdf","content-type":"application/pdf","size":2048,
                 "updated_at":"2026-11-01T00:00:00Z"}""");
        json("/api/v1/announcements?context_codes%5B%5D=course_9&start_date=2000-01-01&per_page=50", """
                [{"title":"중간고사 범위","message":"<a href=\\"/courses/9/files/101\\">자료</a>",
                  "attachments":[{"id":201,"display_name":"범위.pdf","content-type":"application/pdf","size":10}]}]""");
        json("/api/v1/courses/9/discussion_topics?per_page=50", """
                [{"title":"질문 게시판","message":"<a href=\\"https://canvas.test/courses/9/files/301/download\\">x</a>",
                  "attachments":[]}]""");
        json("/api/v1/courses/9/files/301", """
                {"id":301,"display_name":"풀이","content-type":"application/pdf","size":5}""");
        canvas.expect(requestTo(BASE + "/api/v1/courses/9/files?content_types%5B%5D=application/pdf&per_page=100&sort=updated_at&order=desc"))
                .andRespond(withStatus(HttpStatus.FORBIDDEN));   // 파일 메뉴를 숨긴 과목

        List<CanvasClient.CanvasPdf> got = client().pdfs(9);
        assertEquals(List.of(101L, 201L, 301L), got.stream().map(CanvasClient.CanvasPdf::fileId).toList());
        assertEquals("module", got.get(0).source());
        assertEquals("7주차 > Chapter 12. IO Systems.pdf", got.get(0).sourceTitle());
        assertEquals("announcement", got.get(1).source());
        assertEquals("discussion", got.get(2).source());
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
        CanvasClient.Download d = client().download(101);
        assertEquals("ch12.pdf", d.name());
        assertArrayEquals(pdf, d.data());
        canvas.verify();
    }

    @Test
    void expiredTokenBecomesForbidden() {
        canvas.expect(requestTo(BASE + "/api/v1/users/self")).andRespond(withStatus(HttpStatus.UNAUTHORIZED));
        ApiException e = assertThrows(ApiException.class, () -> client().self());
        assertEquals(HttpStatus.FORBIDDEN, e.status());
    }
}
