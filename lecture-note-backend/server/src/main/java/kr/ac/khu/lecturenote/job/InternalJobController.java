package kr.ac.khu.lecturenote.job;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Map;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.config.AppProperties;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** AI 워커 -> 서버 진행 상황 콜백. 공유 토큰으로 인증한다. */
@RestController
@RequestMapping("/internal/jobs")
public class InternalJobController {

    public record JobUpdate(Job.Status status, String stage, Float progress, String message,
                            List<Map<String, Object>> models) {
    }

    public record Abandon(List<Long> keep) {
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
        check(header);
        return JobDto.of(jobService.applyUpdate(jobId, body.status(), body.stage(), body.progress(), body.message(),
                body.models()));
    }

    /** 새로 켜진 워커가 자기가 아는 작업 id 를 보내면, 나머지 진행 중 작업을 실패로 정리한다. */
    @PostMapping("/abandon")
    public Map<String, Object> abandon(@RequestHeader(value = "X-Internal-Token", required = false) String header,
                                       @RequestBody Abandon body) {
        check(header);
        int n = jobService.abandonUnknown(body.keep() == null ? List.of() : body.keep(),
                "ENGINE_RESTARTED: 노트 엔진이 다시 켜지면서 이 작업이 멈췄습니다.");
        return Map.of("failed", n);
    }

    private void check(String header) {
        if (header == null || !MessageDigest.isEqual(token, header.getBytes(StandardCharsets.UTF_8))) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "invalid internal token");
        }
    }
}
