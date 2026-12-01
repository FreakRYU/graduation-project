package kr.ac.khu.lecturenote.lecture;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "lectures")
public class Lecture {

    public enum Status { UPLOADED, PROCESSING, READY, FAILED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "course_id", nullable = false)
    private Long courseId;

    @Column(name = "session_no", nullable = false)
    private int sessionNo;

    @Column(nullable = false)
    private String title;

    /** STORAGE_ROOT 기준 상대 경로 */
    @Column(name = "audio_path", nullable = false)
    private String audioPath;

    @Column(name = "pdf_path")
    private String pdfPath;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status = Status.UPLOADED;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    protected Lecture() {
    }

    public Lecture(Long courseId, int sessionNo, String title) {
        this.courseId = courseId;
        this.sessionNo = sessionNo;
        this.title = title;
        this.audioPath = "";
    }

    public Long getId() {
        return id;
    }

    public Long getCourseId() {
        return courseId;
    }

    public int getSessionNo() {
        return sessionNo;
    }

    public String getTitle() {
        return title;
    }

    public String getAudioPath() {
        return audioPath;
    }

    public String getPdfPath() {
        return pdfPath;
    }

    public Status getStatus() {
        return status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setFiles(String audioPath, String pdfPath) {
        this.audioPath = audioPath;
        this.pdfPath = pdfPath;
    }

    public void setStatus(Status status) {
        this.status = status;
    }
}
