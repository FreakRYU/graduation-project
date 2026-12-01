package kr.ac.khu.lecturenote.worker;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.config.AppProperties;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** FastAPI AI 워커 호출. 모든 요청에 내부 공유 토큰을 붙인다. */
@Component
public class WorkerClient {

    public record JobRequest(long jobId, long lectureId, long courseId, int sessionNo, String title,
                             String audioPath, String pdfPath, Map<String, Object> options) {
    }

    public record AskRequest(long courseId, String question, List<Long> lectureIds, Integer topK) {
    }

    private final RestClient client;

    public WorkerClient(AppProperties props) {
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(Duration.ofSeconds(5));
        // 질의응답은 LLM 호출이 포함되어 오래 걸릴 수 있다
        rf.setReadTimeout(Duration.ofMinutes(3));
        this.client = RestClient.builder()
                .baseUrl(props.worker().baseUrl())
                .requestFactory(rf)
                .defaultHeader("X-Internal-Token", props.worker().internalToken())
                .build();
    }

    public void submitJob(JobRequest req) {
        client.post().uri("/jobs").contentType(MediaType.APPLICATION_JSON).body(req).retrieve().toBodilessEntity();
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> ask(AskRequest req) {
        try {
            return client.post().uri("/rag/ask").contentType(MediaType.APPLICATION_JSON).body(req)
                    .retrieve().body(Map.class);
        } catch (RestClientException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "AI worker error: " + e.getMessage());
        }
    }
}
