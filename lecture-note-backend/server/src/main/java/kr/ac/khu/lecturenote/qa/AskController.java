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

    private final CourseRepository courses;
    private final LectureRepository lectures;
    private final WorkerClient worker;

    public AskController(CourseRepository courses, LectureRepository lectures, WorkerClient worker) {
        this.courses = courses;
        this.lectures = lectures;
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
}
