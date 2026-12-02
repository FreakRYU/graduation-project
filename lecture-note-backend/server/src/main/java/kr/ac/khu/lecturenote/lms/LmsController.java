package kr.ac.khu.lecturenote.lms;

import java.util.List;
import kr.ac.khu.lecturenote.common.CurrentUser;
import kr.ac.khu.lecturenote.integration.IntegrationService;
import kr.ac.khu.lecturenote.integration.IntegrationService.Kind;
import kr.ac.khu.lecturenote.lecture.LectureAccess;
import kr.ac.khu.lecturenote.lecture.LectureController;
import kr.ac.khu.lecturenote.lecture.StorageService;
import jakarta.validation.constraints.Positive;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Canvas LMS 에서 강의자료 PDF 를 골라 회차에 붙인다. 먼저 PUT /api/integrations/canvas 로 연결해 둔다. */
@RestController
public class LmsController {

    public record ImportPdfRequest(@Positive long fileId) {
    }

    private final IntegrationService integrations;
    private final CanvasClientFactory canvas;
    private final LectureAccess access;
    private final StorageService storage;
    private final LectureController lectures;

    public LmsController(IntegrationService integrations, CanvasClientFactory canvas, LectureAccess access,
                         StorageService storage, LectureController lectures) {
        this.integrations = integrations;
        this.canvas = canvas;
        this.access = access;
        this.storage = storage;
        this.lectures = lectures;
    }

    @GetMapping("/api/lms/canvas/courses")
    public List<CanvasClient.CanvasCourse> courses(@AuthenticationPrincipal Jwt jwt) {
        return client(jwt).courses();
    }

    /** 과목의 PDF 목록 (주차학습 · 공지 · 게시판 · 파일 메뉴) */
    @GetMapping("/api/lms/canvas/courses/{canvasCourseId}/pdfs")
    public List<CanvasClient.CanvasPdf> pdfs(@AuthenticationPrincipal Jwt jwt, @PathVariable long canvasCourseId) {
        return client(jwt).pdfs(canvasCourseId);
    }

    /** Canvas 파일을 내려받아 회차의 강의자료로 붙인다. 노트에 반영하려면 작업을 다시 실행한다 */
    @PostMapping("/api/lectures/{lectureId}/pdf/canvas")
    public LectureController.LectureDto importPdf(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId,
                                                  @RequestBody ImportPdfRequest req) {
        long userId = CurrentUser.id(jwt);
        access.getOwned(lectureId, userId);
        CanvasClient.Download d = client(jwt).download(req.fileId());
        String path = storage.savePdf(lectureId, d.data());
        lectures.setPdf(lectureId, path);
        return lectures.get(jwt, lectureId);
    }

    private CanvasClient client(Jwt jwt) {
        IntegrationService.Connection c = integrations.require(CurrentUser.id(jwt), Kind.canvas);
        return canvas.create(c.baseUrl(), c.token());
    }
}
