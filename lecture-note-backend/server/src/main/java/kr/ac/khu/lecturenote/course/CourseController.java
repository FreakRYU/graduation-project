package kr.ac.khu.lecturenote.course;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import kr.ac.khu.lecturenote.common.CurrentUser;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/courses")
public class CourseController {

    public record CreateCourseRequest(@NotBlank @Size(max = 200) String title) {
    }

    public record CourseDto(long id, String title, Instant createdAt) {
        static CourseDto of(Course c) {
            return new CourseDto(c.getId(), c.getTitle(), c.getCreatedAt());
        }
    }

    private final CourseRepository courses;

    public CourseController(CourseRepository courses) {
        this.courses = courses;
    }

    @GetMapping
    public List<CourseDto> list(@AuthenticationPrincipal Jwt jwt) {
        return courses.findByOwnerIdOrderByIdDesc(CurrentUser.id(jwt)).stream().map(CourseDto::of).toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CourseDto create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateCourseRequest req) {
        return CourseDto.of(courses.save(new Course(CurrentUser.id(jwt), req.title().trim())));
    }

    @GetMapping("/{courseId}")
    public CourseDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable long courseId) {
        return CourseDto.of(courses.getOwned(courseId, CurrentUser.id(jwt)));
    }

    @DeleteMapping("/{courseId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable long courseId) {
        courses.delete(courses.getOwned(courseId, CurrentUser.id(jwt)));
    }
}
