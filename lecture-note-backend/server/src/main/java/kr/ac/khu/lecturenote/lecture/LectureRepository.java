package kr.ac.khu.lecturenote.lecture;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface LectureRepository extends JpaRepository<Lecture, Long> {

    List<Lecture> findByCourseIdOrderBySessionNo(Long courseId);

    boolean existsByCourseIdAndSessionNo(Long courseId, int sessionNo);
}
