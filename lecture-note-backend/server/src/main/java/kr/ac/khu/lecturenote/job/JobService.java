package kr.ac.khu.lecturenote.job;

import java.util.EnumSet;
import java.util.Map;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.lecture.Lecture;
import kr.ac.khu.lecturenote.lecture.LectureRepository;
import kr.ac.khu.lecturenote.worker.WorkerClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClientException;

@Service
public class JobService {

    private static final Logger log = LoggerFactory.getLogger(JobService.class);

    private final JobRepository jobs;
    private final LectureRepository lectures;
    private final WorkerClient worker;
    private final TransactionTemplate tx;

    public JobService(JobRepository jobs, LectureRepository lectures, WorkerClient worker, TransactionTemplate tx) {
        this.jobs = jobs;
        this.lectures = lectures;
        this.worker = worker;
        this.tx = tx;
    }

    /** 작업을 만들고(커밋 후) 워커에 넘긴다. 워커가 응답하지 않으면 작업을 FAILED 로 남긴다. */
    public Job start(Lecture lecture, Map<String, Object> options) {
        Job job = tx.execute(s -> {
            if (jobs.existsByLectureIdAndStatusIn(lecture.getId(), EnumSet.of(Job.Status.QUEUED, Job.Status.RUNNING))) {
                throw new ApiException(HttpStatus.CONFLICT, "a job is already running for this lecture");
            }
            Lecture l = lectures.findById(lecture.getId()).orElseThrow();
            l.setStatus(Lecture.Status.PROCESSING);
            return jobs.save(new Job(l.getId(), options));
        });

        try {
            worker.submitJob(new WorkerClient.JobRequest(job.getId(), lecture.getId(), lecture.getCourseId(),
                    lecture.getSessionNo(), lecture.getTitle(), lecture.getAudioPath(), lecture.getPdfPath(), job.getOptions()));
        } catch (RestClientException e) {
            log.warn("worker submit failed for job {}: {}", job.getId(), e.getMessage());
            return applyUpdate(job.getId(), Job.Status.FAILED, "submit", null, "AI worker unavailable: " + e.getMessage());
        }
        return job;
    }

    /** 워커가 보내는 진행 상황 반영. 회차 상태도 함께 바꾼다. */
    public Job applyUpdate(long jobId, Job.Status status, String stage, Float progress, String message) {
        return tx.execute(s -> {
            Job job = jobs.findById(jobId).orElseThrow(() -> ApiException.notFound("job"));
            if (job.getStatus().terminal()) {
                return job; // 끝난 작업에 늦게 도착한 업데이트는 무시
            }
            job.update(status, stage, progress, message);
            if (status != null) {
                lectures.findById(job.getLectureId()).ifPresent(l -> {
                    switch (status) {
                        case DONE -> l.setStatus(Lecture.Status.READY);
                        case FAILED -> l.setStatus(Lecture.Status.FAILED);
                        default -> l.setStatus(Lecture.Status.PROCESSING);
                    }
                });
            }
            return job;
        });
    }
}
