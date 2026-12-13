package kr.ac.khu.lecturenote.qa;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import kr.ac.khu.lecturenote.common.CurrentUser;
import kr.ac.khu.lecturenote.course.CourseRepository;
import kr.ac.khu.lecturenote.lecture.Lecture;
import kr.ac.khu.lecturenote.lecture.LectureAccess;
import kr.ac.khu.lecturenote.lecture.LectureRepository;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.worker.WorkerClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** 근거 인용형 RAG 질의응답. 검색·답변은 AI 워커가 하고 서버는 권한 확인 후 중계한다. */
@RestController
public class AskController {

    public record AskRequest(@NotBlank @Size(max = 2000) String question,
                             List<Long> lectureIds,
                             @Min(1) @Max(20) Integer topK) {
    }

    /** 앱에서 고친 노트. sections 가 없으면 원래 노트로 색인을 다시 만든다 */
    public record IndexRequest(@Size(max = 500) List<WorkerClient.IndexSection> sections) {
    }

    private final CourseRepository courses;
    private final LectureRepository lectures;
    private final LectureAccess access;
    private final WorkerClient worker;

    public AskController(CourseRepository courses, LectureRepository lectures, LectureAccess access,
                         WorkerClient worker) {
        this.courses = courses;
        this.lectures = lectures;
        this.access = access;
        this.worker = worker;
    }

    @PostMapping("/api/courses/{courseId}/ask")
    public Map<String, Object> ask(@AuthenticationPrincipal Jwt jwt, @PathVariable long courseId,
                                   @Valid @RequestBody AskRequest req) {
        courses.getOwned(courseId, CurrentUser.id(jwt));
        if (req.lectureIds() != null && !req.lectureIds().isEmpty()) {
            List<Long> own = lectures.findByCourseIdOrderBySessionNo(courseId).stream().map(Lecture::getId).toList();
            if (!own.containsAll(req.lectureIds())) {
                throw ApiException.badRequest("lectureIds must belong to the course");
            }
        }
        return worker.ask(new WorkerClient.AskRequest(courseId, req.question().trim(), req.lectureIds(), req.topK()));
    }

    /** 질문에 쓰는 색인만 다시 만든다 (노트를 고쳤거나 검색 모델이 바뀌었을 때). 저장된 노트는 바꾸지 않는다 */
    @PostMapping("/api/lectures/{lectureId}/index")
    public Map<String, Object> index(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId,
                                     @Valid @RequestBody(required = false) IndexRequest req) {
        Lecture l = access.getOwned(lectureId, CurrentUser.id(jwt));
        return worker.index(new WorkerClient.IndexRequest(l.getCourseId(), l.getId(), l.getSessionNo(),
                req == null ? null : req.sections()));
    }
}
