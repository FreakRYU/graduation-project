package kr.ac.khu.lecturenote.job;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import kr.ac.khu.lecturenote.lecture.LectureRepository;
import kr.ac.khu.lecturenote.worker.WorkerClient;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

/** 새로 켜진 워커가 모르는 진행 중 작업만 실패로 바뀌는지 */
class JobServiceAbandonTest {

    private static Job job(long id, Job.Status status) {
        Job j = new Job(1L, Map.of());
        ReflectionTestUtils.setField(j, "id", id);
        ReflectionTestUtils.setField(j, "status", status);
        return j;
    }

    @Test
    @SuppressWarnings("unchecked")
    void failsOnlyJobsTheWorkerDoesNotKnow() {
        JobRepository jobs = mock(JobRepository.class);
        LectureRepository lectures = mock(LectureRepository.class);
        TransactionTemplate tx = mock(TransactionTemplate.class);
        when(tx.execute(any())).thenAnswer(a -> ((TransactionCallback<Object>) a.getArgument(0)).doInTransaction(null));

        Job orphan = job(10, Job.Status.RUNNING);
        Job kept = job(11, Job.Status.QUEUED);
        when(jobs.findByStatusIn(any())).thenReturn(List.of(orphan, kept));
        when(jobs.findById(10L)).thenReturn(Optional.of(orphan));
        when(jobs.findById(11L)).thenReturn(Optional.of(kept));
        when(lectures.findById(any())).thenReturn(Optional.empty());

        JobService service = new JobService(jobs, lectures, mock(WorkerClient.class), tx);
        int n = service.abandonUnknown(List.of(11L), "ENGINE_RESTARTED: test");

        assertThat(n).isEqualTo(1);
        assertThat(orphan.getStatus()).isEqualTo(Job.Status.FAILED);
        assertThat(kept.getStatus()).isEqualTo(Job.Status.QUEUED);
    }
}
