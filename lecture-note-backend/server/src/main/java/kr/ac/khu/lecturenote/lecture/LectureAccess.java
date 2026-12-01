package kr.ac.khu.lecturenote.lecture;

import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.course.CourseRepository;
import org.springframework.stereotype.Component;

/** 강의 회차 접근 권한 확인: 회차가 속한 과목의 소유자만 접근할 수 있다. */
@Component
public class LectureAccess {

    private final LectureRepository lectures;
    private final CourseRepository courses;

    public LectureAccess(LectureRepository lectures, CourseRepository courses) {
        this.lectures = lectures;
        this.courses = courses;
    }

    public Lecture getOwned(long lectureId, long userId) {
        Lecture lecture = lectures.findById(lectureId).orElseThrow(() -> ApiException.notFound("lecture"));
        courses.getOwned(lecture.getCourseId(), userId);
        return lecture;
    }
}
