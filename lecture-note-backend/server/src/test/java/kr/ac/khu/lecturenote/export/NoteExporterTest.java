package kr.ac.khu.lecturenote.export;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.lecture.NoteQueryService.NoteDto;
import kr.ac.khu.lecturenote.lecture.NoteQueryService.Section;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

class NoteExporterTest {

    private static final String FULL = """
            # 1회차 I/O Systems

            ## 전체 요약

            요약

            ---

            ## [00:00:02 ~ 00:07:41] 버스 구조

            ![3쪽 · 00:00:02](slide:3)

            본문 1

            ---

            ## [00:07:41 ~ 00:12:00] 폴링

            *(그림: 웹 화면에서 표시)*

            본문 2
            """;

    private static NoteDto note() {
        Section s1 = new Section(1, "버스 구조", 2, 461, List.of(3), List.of(), "본문 1", null, null);
        Section s2 = new Section(5, "폴링", 461, 720, List.of(), List.of(), "본문 2", "<svg/>", "/public/x");
        return new NoteDto(7, "요약", FULL, "both", List.of(s1, s2));
    }

    @Test
    void placeholderBecomesFigureOfMatchingSectionAndTitleIsStripped() {
        String md = NoteExporter.portable(note(), new NoteExporter.Options(true, true, true));
        assertEquals(false, md.contains("# 1회차"));
        assertEquals(true, md.contains("![3쪽 · 00:00:02](slide:3)"));
        assertEquals(true, md.contains("## [00:07:41 ~ 00:12:00] 폴링\n\n![도식](figure:5)\n\n본문 2"));
    }

    @Test
    void optionsDropSlidesAndFigures() {
        String md = NoteExporter.portable(note(), new NoteExporter.Options(false, false, false));
        assertEquals(true, md.startsWith("# 1회차 I/O Systems"));
        assertEquals(false, md.contains("slide:"));
        assertEquals(false, md.contains("figure:"));
        assertEquals(false, md.contains("그림: 웹"));
    }

    /** 고친 노트: 보낸 글과 제목을 쓰고, 넣은 사진은 노션에 올린다. 이어 쓰다 실패하면 만들던 페이지를 치운다 */
    @Test
    void editedNoteUploadsPhotosAndTrashesHalfWrittenPage() {
        RestClient.Builder b = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(b).build();
        NotionClient notion = new NotionClient(b, "https://n.test/v1", "tok");
        server.expect(requestTo("https://n.test/v1/file_uploads")).andExpect(jsonPath("$.filename").value("photo-1.png"))
                .andRespond(withSuccess("{\"id\":\"up1\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://n.test/v1/file_uploads/up1/send"))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://n.test/v1/pages"))
                .andExpect(jsonPath("$.properties.title.title[0].text.content").value("운영체제 · 1회차"))
                .andExpect(jsonPath("$.children[0].image.file_upload.id").value("up1"))
                .andExpect(jsonPath("$.children.length()").value(100))
                .andRespond(withSuccess("{\"id\":\"p1\",\"url\":\"https://notion.so/p1\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://n.test/v1/blocks/p1/children")).andRespond(withServerError());
        server.expect(requestTo("https://n.test/v1/pages/p1")).andExpect(jsonPath("$.archived").value(true))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));

        String md = "![칠판](photo:0)\n\n![없음](photo:7)\n\n" + "문단\n\n".repeat(120);
        NoteExporter exporter = new NoteExporter(null, null, null, null);
        assertThrows(ApiException.class, () -> exporter.toNotion(7, notion, "parent", new NoteExporter.Options(true, true, true),
                new NoteExporter.Edited("운영체제 · 1회차", md, List.of("data:image/png;base64,AAAA"))));
        server.verify();
    }

    /** 실제 연결로도 PATCH 가 나가야 한다 (HttpURLConnection 은 PATCH 를 못 보낸다) */
    @Test
    void appendSendsPatchOverRealConnection() throws Exception {
        HttpServer http = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        List<String> seen = new CopyOnWriteArrayList<>();
        http.createContext("/", ex -> {
            seen.add(ex.getRequestMethod() + " " + ex.getRequestURI());
            ex.getRequestBody().readAllBytes();
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, 2);
            ex.getResponseBody().write("{}".getBytes());
            ex.close();
        });
        http.start();
        try {
            NotionClient.create("http://127.0.0.1:" + http.getAddress().getPort() + "/v1", "tok").append("p1", List.of());
        } finally {
            http.stop(0);
        }
        assertEquals(List.of("PATCH /v1/blocks/p1/children"), seen);
    }
}
