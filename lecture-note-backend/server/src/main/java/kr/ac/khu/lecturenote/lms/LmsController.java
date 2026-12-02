package kr.ac.khu.lecturenote.lms;

import java.util.List;
import kr.ac.khu.lecturenote.common.CurrentUser;
import kr.ac.khu.lecturenote.integration.IntegrationService;
import kr.ac.khu.lecturenote.integration.IntegrationService.Kind;
import kr.ac.khu.lecturenote.lecture.LectureAccess;
import kr.ac.khu.lecturenote.lecture.LectureController;
import kr.ac.khu.lecturenote.lecture.StorageService;
import kr.ac.khu.lecturenote.common.ApiException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Canvas LMS 에서 강의자료(PDF · PPT · PPTX)를 골라 회차에 붙인다. 먼저 PUT /api/integrations/canvas 로 연결해 둔다. */
@RestController
public class LmsController {

    /** ref: 목록의 ref("canvas:123", "commons:abc…"). 예전 형식인 fileId 도 받는다 */
    public record ImportPdfRequest(String ref, Long fileId) {

        String resolved() {
            if (ref != null && !ref.isBlank()) {
                return ref.trim();
            }
            if (fileId != null && fileId > 0) {
                return "canvas:" + fileId;
            }
            throw ApiException.badRequest("ref is required");
        }
    }

    private final IntegrationService integrations;
    private final CanvasClientFactory canvas;
    private final LectureAccess access;
    private final StorageService storage;
    private final LectureController lectures;
    private final SlideConverter converter;

    public LmsController(IntegrationService integrations, CanvasClientFactory canvas, LectureAccess access,
                         StorageService storage, LectureController lectures, SlideConverter converter) {
        this.converter = converter;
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

    /** 과목의 강의자료 목록 (주차학습 · 공지 · 게시판 · 파일 메뉴, LearningX 주차학습 · 게시판 포함) */
    @GetMapping("/api/lms/canvas/courses/{canvasCourseId}/materials")
    public List<CanvasClient.Material> materials(@AuthenticationPrincipal Jwt jwt, @PathVariable long canvasCourseId) {
        return client(jwt).materials(canvasCourseId);
    }

    /** 강의자료를 내려받아(PPT · PPTX 는 PDF 로 바꿔) 회차의 강의자료로 붙인다. 노트에 반영하려면 작업을 다시 실행한다 */
    @PostMapping("/api/lectures/{lectureId}/pdf/canvas")
    public LectureController.LectureDto importPdf(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId,
                                                  @RequestBody ImportPdfRequest req) {
        long userId = CurrentUser.id(jwt);
        access.getOwned(lectureId, userId);
        CanvasClient.Download d = client(jwt).download(req.resolved());
        byte[] pdf = "pdf".equals(d.format()) ? d.data() : converter.toPdf(d.data(), d.format());
        String path = storage.savePdf(lectureId, pdf);
        lectures.setPdf(lectureId, path);
        return lectures.get(jwt, lectureId);
    }

    private CanvasClient client(Jwt jwt) {
        IntegrationService.Connection c = integrations.require(CurrentUser.id(jwt), Kind.canvas);
        return canvas.create(c.baseUrl(), c.token());
    }
}
