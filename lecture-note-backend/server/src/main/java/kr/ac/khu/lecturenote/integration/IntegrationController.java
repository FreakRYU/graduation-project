package kr.ac.khu.lecturenote.integration;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import kr.ac.khu.lecturenote.common.CurrentUser;
import kr.ac.khu.lecturenote.config.AppProperties;
import kr.ac.khu.lecturenote.export.NoteExporter;
import kr.ac.khu.lecturenote.export.NotionClient;
import kr.ac.khu.lecturenote.integration.IntegrationService.Kind;
import kr.ac.khu.lecturenote.lms.CanvasClient;
import kr.ac.khu.lecturenote.lms.CanvasClientFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 외부 서비스 연결. 연결할 때 토큰이 실제로 되는지 한 번 확인하고 저장한다.
 * - Canvas: 학교 LMS 주소 + 계정 설정 > 새 액세스 토큰
 * - 노션: 내부 통합(Integration) 토큰 + 노트를 넣을 상위 페이지(그 페이지에 통합을 연결해 둬야 한다)
 */
@RestController
public class IntegrationController {

    public record CanvasConnectRequest(@NotBlank @Size(max = 300) String baseUrl, @NotBlank @Size(max = 500) String token) {
    }

    public record NotionConnectRequest(@NotBlank @Size(max = 500) String token, @NotBlank @Size(max = 500) String parentPage) {
    }

    private final IntegrationService integrations;
    private final CanvasClientFactory canvas;
    private final AppProperties props;

    public IntegrationController(IntegrationService integrations, CanvasClientFactory canvas, AppProperties props) {
        this.integrations = integrations;
        this.canvas = canvas;
        this.props = props;
    }

    @GetMapping("/api/integrations")
    public List<IntegrationService.IntegrationDto> list(@AuthenticationPrincipal Jwt jwt) {
        return integrations.list(CurrentUser.id(jwt));
    }

    @PutMapping("/api/integrations/canvas")
    public Map<String, Object> connectCanvas(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CanvasConnectRequest req) {
        CanvasClient client = canvas.create(req.baseUrl(), req.token().strip());
        CanvasClient.CanvasUser me = client.self();
        integrations.save(CurrentUser.id(jwt), Kind.canvas, client.baseUrl(), req.token().strip(), String.valueOf(me.id()));
        return Map.of("kind", "canvas", "baseUrl", client.baseUrl(), "userName", me.name());
    }

    @PutMapping("/api/integrations/notion")
    public Map<String, Object> connectNotion(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody NotionConnectRequest req) {
        String pageId = NotionClient.pageId(req.parentPage());
        String title = NotionClient.create(NoteExporter.notionApi(props), req.token().strip()).pageTitle(pageId);
        integrations.save(CurrentUser.id(jwt), Kind.notion, null, req.token().strip(), pageId);
        return Map.of("kind", "notion", "parentPageId", pageId, "parentTitle", title);
    }

    @DeleteMapping("/api/integrations/{kind}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disconnect(@AuthenticationPrincipal Jwt jwt, @PathVariable Kind kind) {
        integrations.delete(CurrentUser.id(jwt), kind);
    }
}
