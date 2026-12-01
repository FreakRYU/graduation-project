package kr.ac.khu.lecturenote.job;

import java.time.Instant;
import java.util.Map;

public record JobDto(long id, long lectureId, Job.Status status, String stage, float progress, String message,
                     Map<String, Object> options, Instant createdAt, Instant startedAt, Instant finishedAt) {

    public static JobDto of(Job j) {
        return new JobDto(j.getId(), j.getLectureId(), j.getStatus(), j.getStage(), j.getProgress(), j.getMessage(),
                j.getOptions(), j.getCreatedAt(), j.getStartedAt(), j.getFinishedAt());
    }
}
