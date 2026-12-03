package kr.ac.khu.lecturenote.job;

import java.time.Instant;
import java.util.List;
import java.util.Map;

public record JobDto(long id, long lectureId, Job.Status status, String stage, float progress, String message,
                     Map<String, Object> options, List<Map<String, Object>> models,
                     Instant createdAt, Instant startedAt, Instant finishedAt) {

    public static JobDto of(Job j) {
        return new JobDto(j.getId(), j.getLectureId(), j.getStatus(), j.getStage(), j.getProgress(), j.getMessage(),
                j.getOptions(), j.getModels(), j.getCreatedAt(), j.getStartedAt(), j.getFinishedAt());
    }
}
