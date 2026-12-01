package kr.ac.khu.lecturenote.job;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.config.AppProperties;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** AI 워커 -> 서버 진행 상황 콜백. 공유 토큰으로 인증한다. */
@RestController
@RequestMapping("/internal/jobs")
public class InternalJobController {

    public record JobUpdate(Job.Status status, String stage, Float progress, String message) {
    }

    private final JobService jobService;
    private final byte[] token;

    public InternalJobController(JobService jobService, AppProperties props) {
        this.jobService = jobService;
        this.token = props.worker().internalToken().getBytes(StandardCharsets.UTF_8);
    }

    @PatchMapping("/{jobId}")
    public JobDto update(@RequestHeader(value = "X-Internal-Token", required = false) String header,
                         @PathVariable long jobId, @RequestBody JobUpdate body) {
        if (header == null || !MessageDigest.isEqual(token, header.getBytes(StandardCharsets.UTF_8))) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "invalid internal token");
        }
        return JobDto.of(jobService.applyUpdate(jobId, body.status(), body.stage(), body.progress(), body.message()));
    }
}
