package kr.ac.khu.lecturenote.export;

import java.nio.charset.StandardCharsets;
import java.util.List;
import kr.ac.khu.lecturenote.common.CurrentUser;
import kr.ac.khu.lecturenote.integration.IntegrationService;
import kr.ac.khu.lecturenote.integration.IntegrationService.Kind;
import kr.ac.khu.lecturenote.lecture.LectureAccess;
import org.springframework.http.ContentDisposition;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 노트 내보내기: velog 붙여넣기용 마크다운, .md 다운로드, 노션 페이지 */
@RestController
public class ExportController {

    /**
     * parentPage 를 비우면 연동할 때 정한 상위 페이지에 만든다.
     * token: 토큰을 서버에 맡기지 않고 요청마다 보내는 쪽(데스크톱 앱)이 쓴다. 이때 parentPage 가 꼭 있어야 한다.
     * markdown: 사용자가 고친 노트. 그림은 slide:쪽, figure:구간, photo:순번(photos 의 data URL) 으로 가리킨다.
     */
    public record NotionExportRequest(String parentPage, Boolean slides, Boolean figures, String token, String title,
                                      String markdown, List<String> photos) {
    }

    private final NoteExporter exporter;
    private final LectureAccess access;
    private final IntegrationService integrations;

    public ExportController(NoteExporter exporter, LectureAccess access, IntegrationService integrations) {
        this.exporter = exporter;
        this.access = access;
        this.integrations = integrations;
    }

    /**
     * target=velog: 제목 줄을 빼고(velog 는 제목 칸이 따로 있다) 이미지를 공개 주소로 넣는다.
     * target=markdown: 제목 포함. download=true 면 .md 파일로 내려준다.
     */
    @GetMapping("/api/lectures/{lectureId}/export/markdown")
    public ResponseEntity<String> markdown(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId,
                                           @RequestParam(defaultValue = "velog") String target,
                                           @RequestParam(defaultValue = "true") boolean slides,
                                           @RequestParam(defaultValue = "true") boolean figures,
                                           @RequestParam(defaultValue = "false") boolean download) {
        access.getOwned(lectureId, CurrentUser.id(jwt));
        String md = exporter.markdown(lectureId, new NoteExporter.Options(slides, figures, "velog".equals(target)));
        ResponseEntity.BodyBuilder r = ResponseEntity.ok()
                .contentType(new MediaType("text", "markdown", StandardCharsets.UTF_8))
                .header("X-Note-Title", java.net.URLEncoder.encode(exporter.title(lectureId), StandardCharsets.UTF_8));
        if (download) {
            r.header("Content-Disposition", ContentDisposition.attachment()
                    .filename(exporter.title(lectureId) + ".md", StandardCharsets.UTF_8).build().toString());
        }
        return r.body(md);
    }

    @PostMapping("/api/lectures/{lectureId}/export/notion")
    public NoteExporter.NotionResult notion(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId,
                                            @RequestBody(required = false) NotionExportRequest req) {
        long userId = CurrentUser.id(jwt);
        access.getOwned(lectureId, userId);
        NotionExportRequest r = req == null ? new NotionExportRequest(null, null, null, null, null, null, null) : req;
        boolean ownToken = r.token() != null && !r.token().isBlank();
        String token;
        String parent;
        if (ownToken) {
            token = r.token().strip();
            parent = NotionClient.pageId(r.parentPage());
        } else {
            IntegrationService.Connection c = integrations.require(userId, Kind.notion);
            token = c.token();
            parent = r.parentPage() == null || r.parentPage().isBlank() ? c.target() : NotionClient.pageId(r.parentPage());
        }
        return exporter.toNotion(lectureId, token, parent,
                new NoteExporter.Options(r.slides() == null || r.slides(), r.figures() == null || r.figures(), true),
                new NoteExporter.Edited(r.title(), r.markdown(), r.photos()));
    }
}
