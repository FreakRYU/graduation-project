package kr.ac.khu.lecturenote.lecture;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.common.CurrentUser;
import kr.ac.khu.lecturenote.course.CourseRepository;
import kr.ac.khu.lecturenote.job.JobDto;
import kr.ac.khu.lecturenote.job.JobRepository;
import kr.ac.khu.lecturenote.job.JobService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
public class LectureController {

    public record LectureDto(long id, long courseId, int sessionNo, String title, Lecture.Status status,
                             boolean hasPdf, Instant createdAt, JobDto latestJob) {
    }

    private final LectureRepository lectures;
    private final CourseRepository courses;
    private final LectureAccess access;
    private final StorageService storage;
    private final JobRepository jobs;
    private final JobService jobService;
    private final NoteQueryService notes;
    private final TransactionTemplate tx;

    public LectureController(LectureRepository lectures, CourseRepository courses, LectureAccess access,
                             StorageService storage, JobRepository jobs, JobService jobService,
                             NoteQueryService notes, TransactionTemplate tx) {
        this.lectures = lectures;
        this.courses = courses;
        this.access = access;
        this.storage = storage;
        this.jobs = jobs;
        this.jobService = jobService;
        this.notes = notes;
        this.tx = tx;
    }

    @GetMapping("/api/courses/{courseId}/lectures")
    public List<LectureDto> list(@AuthenticationPrincipal Jwt jwt, @PathVariable long courseId) {
        courses.getOwned(courseId, CurrentUser.id(jwt));
        return lectures.findByCourseIdOrderBySessionNo(courseId).stream().map(this::toDto).toList();
    }

    /**
     * 강의 회차 업로드 (multipart). autoStart=true 면 바로 노트 생성 작업을 시작한다.
     * options 예: {"sttProvider":"faster_whisper","allowExternalLlm":true}
     */
    @PostMapping(value = "/api/courses/{courseId}/lectures", consumes = "multipart/form-data")
    @ResponseStatus(HttpStatus.CREATED)
    public LectureDto upload(@AuthenticationPrincipal Jwt jwt, @PathVariable long courseId,
                             @RequestParam int sessionNo, @RequestParam String title,
                             @RequestPart("audio") MultipartFile audio,
                             @RequestPart(value = "pdf", required = false) MultipartFile pdf,
                             @RequestParam(defaultValue = "true") boolean autoStart,
                             @RequestParam(defaultValue = "true") boolean allowExternalLlm,
                             @RequestParam(defaultValue = "slides") String figureMode,
                             @RequestParam(defaultValue = "pipeline") String noteMode) {
        if (!List.of("slides", "generated", "both", "none").contains(figureMode)) {
            throw ApiException.badRequest("figureMode must be slides, generated, both or none");
        }
        if (!List.of("pipeline", "single").contains(noteMode)) {
            throw ApiException.badRequest("noteMode must be pipeline or single");
        }
        courses.getOwned(courseId, CurrentUser.id(jwt));
        if (sessionNo < 1) {
            throw ApiException.badRequest("sessionNo must be >= 1");
        }
        if (audio.isEmpty()) {
            throw ApiException.badRequest("audio file is empty");
        }
        Lecture lecture = tx.execute(s -> {
            if (lectures.existsByCourseIdAndSessionNo(courseId, sessionNo)) {
                throw new ApiException(HttpStatus.CONFLICT, "session " + sessionNo + " already exists");
            }
            Lecture l = lectures.save(new Lecture(courseId, sessionNo, title.trim()));
            String audioPath = storage.saveAudio(l.getId(), audio);
            String pdfPath = (pdf == null || pdf.isEmpty()) ? null : storage.savePdf(l.getId(), pdf);
            l.setFiles(audioPath, pdfPath);
            return l;
        });
        if (autoStart) {
            jobService.start(lecture, Map.of("allowExternalLlm", allowExternalLlm, "figureMode", figureMode, "noteMode", noteMode));
        }
        return toDto(lectures.findById(lecture.getId()).orElseThrow());
    }

    @GetMapping("/api/lectures/{lectureId}")
    public LectureDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId) {
        return toDto(access.getOwned(lectureId, CurrentUser.id(jwt)));
    }

    @DeleteMapping("/api/lectures/{lectureId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId) {
        Lecture l = access.getOwned(lectureId, CurrentUser.id(jwt));
        lectures.delete(l);
        storage.deleteLecture(lectureId);
    }

    /** 이미 만든 회차에 강의자료 PDF 를 붙이거나 바꾼다. 노트에 반영하려면 작업을 다시 실행한다 */
    @PostMapping(value = "/api/lectures/{lectureId}/pdf", consumes = "multipart/form-data")
    public LectureDto attachPdf(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId,
                                @RequestPart("pdf") MultipartFile pdf) {
        Lecture l = access.getOwned(lectureId, CurrentUser.id(jwt));
        if (pdf.isEmpty()) {
            throw ApiException.badRequest("pdf file is empty");
        }
        String path = storage.savePdf(lectureId, pdf);
        return toDto(setPdf(l.getId(), path));
    }

    /** PDF 경로를 회차에 기록한다 (직접 올리기·LMS 가져오기 공통) */
    public Lecture setPdf(long lectureId, String pdfPath) {
        return tx.execute(s -> {
            Lecture l = lectures.findById(lectureId).orElseThrow(() -> ApiException.notFound("lecture"));
            l.setFiles(l.getAudioPath(), pdfPath);
            return lectures.save(l);
        });
    }

    /** 노트 생성 (재)실행 */
    @PostMapping("/api/lectures/{lectureId}/jobs")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public JobDto startJob(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId,
                           @RequestBody(required = false) Map<String, Object> options) {
        Lecture l = access.getOwned(lectureId, CurrentUser.id(jwt));
        return JobDto.of(jobService.start(l, options == null ? Map.of() : options));
    }

    @GetMapping("/api/lectures/{lectureId}/jobs")
    public List<JobDto> jobs(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId) {
        access.getOwned(lectureId, CurrentUser.id(jwt));
        return jobs.findByLectureIdOrderByIdDesc(lectureId).stream().map(JobDto::of).toList();
    }

    @GetMapping("/api/jobs/{jobId}")
    public JobDto job(@AuthenticationPrincipal Jwt jwt, @PathVariable long jobId) {
        var job = jobs.findById(jobId).orElseThrow(() -> ApiException.notFound("job"));
        access.getOwned(job.getLectureId(), CurrentUser.id(jwt));
        return JobDto.of(job);
    }

    @GetMapping("/api/lectures/{lectureId}/note")
    public NoteQueryService.NoteDto note(@AuthenticationPrincipal Jwt jwt, @PathVariable long lectureId) {
        access.getOwned(lectureId, CurrentUser.id(jwt));
        return notes.note(lectureId).orElseThrow(() -> ApiException.notFound("note"));
    }

    @GetMapping("/api/lectures/{lectureId}/transcript")
    public List<NoteQueryService.TranscriptLine> transcript(@AuthenticationPrincipal Jwt jwt,
                                                            @PathVariable long lectureId) {
        access.getOwned(lectureId, CurrentUser.id(jwt));
        return notes.transcript(lectureId);
    }

    private LectureDto toDto(Lecture l) {
        JobDto latest = jobs.findFirstByLectureIdOrderByIdDesc(l.getId()).map(JobDto::of).orElse(null);
        return new LectureDto(l.getId(), l.getCourseId(), l.getSessionNo(), l.getTitle(), l.getStatus(),
                l.getPdfPath() != null, l.getCreatedAt(), latest);
    }
}
