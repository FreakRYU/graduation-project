package kr.ac.khu.lecturenote.lecture;

import java.sql.Array;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** AI 워커가 쓴 산출물 테이블(노트, 전사)을 읽는다. 엔티티로 매핑하지 않고 JDBC 로 직접 읽는다. */
@Service
public class NoteQueryService {

    public record Section(int ord, String title, double startSec, double endSec, List<Integer> pages,
                          String markdown, String svg) {
    }

    public record NoteDto(long lectureId, String summaryMd, String fullMd, List<Section> sections) {
    }

    public record TranscriptLine(int lineNo, double startSec, double endSec, String text) {
    }

    private final JdbcClient jdbc;

    public NoteQueryService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<NoteDto> note(long lectureId) {
        Optional<String[]> head = jdbc.sql("SELECT summary_md, full_md FROM lecture_notes WHERE lecture_id = ?")
                .param(lectureId)
                .query((rs, i) -> new String[] {rs.getString(1), rs.getString(2)})
                .optional();
        if (head.isEmpty()) {
            return Optional.empty();
        }
        List<Section> sections = jdbc.sql("""
                        SELECT ord, title, start_sec, end_sec, pages, markdown, svg
                        FROM note_sections WHERE lecture_id = ? ORDER BY ord""")
                .param(lectureId)
                .query((rs, i) -> new Section(rs.getInt(1), rs.getString(2), rs.getDouble(3), rs.getDouble(4),
                        intList(rs.getArray(5)), rs.getString(6), rs.getString(7)))
                .list();
        return Optional.of(new NoteDto(lectureId, head.get()[0], head.get()[1], sections));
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
