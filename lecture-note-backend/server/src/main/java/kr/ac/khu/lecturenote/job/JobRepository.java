package kr.ac.khu.lecturenote.job;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface JobRepository extends JpaRepository<Job, Long> {

    Optional<Job> findFirstByLectureIdOrderByIdDesc(Long lectureId);

    List<Job> findByLectureIdOrderByIdDesc(Long lectureId);

    List<Job> findByStatusIn(Collection<Job.Status> statuses);

    boolean existsByLectureIdAndStatusIn(Long lectureId, Collection<Job.Status> statuses);
}
