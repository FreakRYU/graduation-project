package kr.ac.khu.lecturenote.job;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "jobs")
public class Job {

    public enum Status { QUEUED, RUNNING, DONE, FAILED;

        public boolean terminal() {
            return this == DONE || this == FAILED;
        }
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "lecture_id", nullable = false)
    private Long lectureId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status = Status.QUEUED;

    private String stage;

    @Column(nullable = false)
    private float progress;

    private String message;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private Map<String, Object> options = new HashMap<>();

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    @Column(name = "started_at")
    private Instant startedAt;

    @Column(name = "finished_at")
    private Instant finishedAt;

    protected Job() {
    }

    public Job(Long lectureId, Map<String, Object> options) {
        this.lectureId = lectureId;
        if (options != null) {
            this.options = new HashMap<>(options);
        }
    }

    public void update(Status newStatus, String stage, Float progress, String message) {
        Instant now = Instant.now();
        if (newStatus != null) {
            if (newStatus == Status.RUNNING && startedAt == null) {
                startedAt = now;
            }
            if (newStatus.terminal()) {
                finishedAt = now;
            }
            this.status = newStatus;
        }
        if (stage != null) {
            this.stage = stage;
        }
        if (progress != null) {
            this.progress = Math.max(0f, Math.min(1f, progress));
        }
        if (message != null) {
            this.message = message;
        }
        this.updatedAt = now;
    }

    public Long getId() {
        return id;
    }

    public Long getLectureId() {
        return lectureId;
    }

    public Status getStatus() {
        return status;
    }

    public String getStage() {
        return stage;
    }

    public float getProgress() {
        return progress;
    }

    public String getMessage() {
        return message;
    }

    public Map<String, Object> getOptions() {
        return options;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public Instant getFinishedAt() {
        return finishedAt;
    }
}
