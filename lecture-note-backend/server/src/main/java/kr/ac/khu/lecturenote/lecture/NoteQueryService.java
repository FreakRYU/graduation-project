package kr.ac.khu.lecturenote.lecture;

import java.sql.Array;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** AI 워커가 쓴 산출물 테이블(노트, 전사)을 읽는다. 엔티티로 매핑하지 않고 JDBC 로 직접 읽는다. */
@Service
public class NoteQueryService {

    /** 시간대에 띄워져 있던 슬라이드. imageUrl 은 서명된 /public 경로 */
    public record Slide(int page, double startSec, double endSec, String imageUrl) {
    }

    public record Section(int ord, String title, double startSec, double endSec, List<Integer> pages,
                          List<Slide> slides, String markdown, String svg, String figureUrl) {
    }

    public record NoteDto(long lectureId, String summaryMd, String fullMd, String figureMode, List<Section> sections) {
    }

    public record TranscriptLine(int lineNo, double startSec, double endSec, String text) {
    }

    private final JdbcClient jdbc;
    private final NoteAssets assets;

    public NoteQueryService(JdbcClient jdbc, NoteAssets assets) {
        this.jdbc = jdbc;
        this.assets = assets;
    }

    public Optional<NoteDto> note(long lectureId) {
        Optional<String[]> head = jdbc.sql("""
                        SELECT summary_md, full_md, coalesce(meta->>'figure_mode', 'generated')
                        FROM lecture_notes WHERE lecture_id = ?""")
                .param(lectureId)
                .query((rs, i) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)})
                .optional();
        if (head.isEmpty()) {
            return Optional.empty();
        }
        Map<Integer, List<Slide>> slides = slides(lectureId);
        List<Section> sections = jdbc.sql("""
                        SELECT ord, title, start_sec, end_sec, pages, markdown, svg
                        FROM note_sections WHERE lecture_id = ? ORDER BY ord""")
                .param(lectureId)
                .query((rs, i) -> {
                    int ord = rs.getInt(1);
                    String svg = rs.getString(7);
                    return new Section(ord, rs.getString(2), rs.getDouble(3), rs.getDouble(4), intList(rs.getArray(5)),
                            slides.getOrDefault(ord, List.of()), rs.getString(6), svg,
                            svg == null ? null : assets.figurePath(lectureId, ord));
                })
                .list();
        return Optional.of(new NoteDto(lectureId, head.get()[0], head.get()[1], head.get()[2], sections));
    }

    /** 구간 번호 → 슬라이드 목록 (이미지가 실제로 있는 쪽만) */
    public Map<Integer, List<Slide>> slides(long lectureId) {
        Map<Integer, List<Slide>> out = new HashMap<>();
        jdbc.sql("""
                        SELECT s.ord, (e->>'page')::int, (e->>'start')::float8, (e->>'end')::float8
                        FROM note_sections s, jsonb_array_elements(s.slides) WITH ORDINALITY AS t(e, n)
                        WHERE s.lecture_id = ? ORDER BY s.ord, t.n""")
                .param(lectureId)
                .query(rs -> {
                    int page = rs.getInt(2);
                    if (assets.hasSlide(lectureId, page)) {
                        out.computeIfAbsent(rs.getInt(1), k -> new ArrayList<>()).add(
                                new Slide(page, rs.getDouble(3), rs.getDouble(4), assets.slidePath(lectureId, page)));
                    }
                });
        return out;
    }

    public List<TranscriptLine> transcript(long lectureId) {
        return jdbc.sql("""
                        SELECT line_no, start_sec, end_sec, text FROM transcript_lines
                        WHERE lecture_id = ? ORDER BY line_no""")
                .param(lectureId)
                .query((rs, i) -> new TranscriptLine(rs.getInt(1), rs.getDouble(2), rs.getDouble(3), rs.getString(4)))
                .list();
    }

    private static List<Integer> intList(Array arr) throws SQLException {
        if (arr == null) {
            return List.of();
        }
        return Arrays.asList((Integer[]) arr.getArray());
    }
}
