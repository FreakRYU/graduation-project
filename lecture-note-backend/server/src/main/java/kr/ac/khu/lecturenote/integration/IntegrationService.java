package kr.ac.khu.lecturenote.integration;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.common.Secrets;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** 사용자별 외부 서비스 연동(Canvas, 노션). 토큰은 암호화해 integrations 테이블에 둔다. */
@Service
public class IntegrationService {

    public enum Kind { canvas, notion }

    /** 복호화한 연동 정보 (서버 안에서만 쓴다) */
    public record Connection(Kind kind, String baseUrl, String token, String target) {
    }

    /** 화면용: 토큰은 끝 4자리만 */
    public record IntegrationDto(Kind kind, String baseUrl, String tokenHint, String target, Instant updatedAt) {
    }

    private final JdbcClient jdbc;
    private final Secrets secrets;

    public IntegrationService(JdbcClient jdbc, Secrets secrets) {
        this.jdbc = jdbc;
        this.secrets = secrets;
    }

    public void save(long userId, Kind kind, String baseUrl, String token, String target) {
        String hint = token.length() <= 4 ? "****" : token.substring(token.length() - 4);
        jdbc.sql("""
                        INSERT INTO integrations (user_id, kind, base_url, token_enc, token_hint, extra, updated_at)
                        VALUES (?, ?, ?, ?, ?, jsonb_build_object('target', ?::text), now())
                        ON CONFLICT (user_id, kind) DO UPDATE SET base_url = EXCLUDED.base_url,
                            token_enc = EXCLUDED.token_enc, token_hint = EXCLUDED.token_hint,
                            extra = EXCLUDED.extra, updated_at = now()""")
                .params(userId, kind.name(), baseUrl, secrets.encrypt(token), hint, target)
                .update();
    }

    public void delete(long userId, Kind kind) {
        jdbc.sql("DELETE FROM integrations WHERE user_id = ? AND kind = ?").params(userId, kind.name()).update();
    }

    public List<IntegrationDto> list(long userId) {
        return jdbc.sql("""
                        SELECT kind, base_url, token_hint, extra->>'target', updated_at
                        FROM integrations WHERE user_id = ? ORDER BY kind""")
                .param(userId)
                .query((rs, i) -> new IntegrationDto(Kind.valueOf(rs.getString(1)), rs.getString(2), rs.getString(3),
                        rs.getString(4), rs.getTimestamp(5).toInstant()))
                .list();
    }

    public Optional<Connection> find(long userId, Kind kind) {
        return jdbc.sql("SELECT base_url, token_enc, extra->>'target' FROM integrations WHERE user_id = ? AND kind = ?")
                .params(userId, kind.name())
                .query((rs, i) -> new Connection(kind, rs.getString(1), secrets.decrypt(rs.getString(2)), rs.getString(3)))
                .optional();
    }

    public Connection require(long userId, Kind kind) {
        return find(userId, kind).orElseThrow(() -> new ApiException(HttpStatus.PRECONDITION_REQUIRED,
                kind + " is not connected. PUT /api/integrations/" + kind + " first"));
    }
}
