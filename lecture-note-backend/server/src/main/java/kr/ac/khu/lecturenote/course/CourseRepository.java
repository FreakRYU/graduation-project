package kr.ac.khu.lecturenote.course;

import java.util.List;
import java.util.Optional;
import kr.ac.khu.lecturenote.common.ApiException;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CourseRepository extends JpaRepository<Course, Long> {

    List<Course> findByOwnerIdOrderByIdDesc(Long ownerId);

    Optional<Course> findByIdAndOwnerId(Long id, Long ownerId);

    /** 다른 사용자의 과목은 존재 자체를 드러내지 않도록 404로 처리한다. */
    default Course getOwned(long id, long ownerId) {
        return findByIdAndOwnerId(id, ownerId).orElseThrow(() -> ApiException.notFound("course"));
    }
}
