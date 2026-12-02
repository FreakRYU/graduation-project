package kr.ac.khu.lecturenote.export;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;
import kr.ac.khu.lecturenote.lecture.NoteQueryService.NoteDto;
import kr.ac.khu.lecturenote.lecture.NoteQueryService.Section;
import org.junit.jupiter.api.Test;

class NoteExporterTest {

    private static final String FULL = """
            # 1회차 I/O Systems

            ## 전체 요약

            요약

            ---

            ## [00:00:02 ~ 00:07:41] 버스 구조

            ![3쪽 · 00:00:02](slide:3)

            본문 1

            ---

            ## [00:07:41 ~ 00:12:00] 폴링

            *(그림: 웹 화면에서 표시)*

            본문 2
            """;

    private static NoteDto note() {
        Section s1 = new Section(1, "버스 구조", 2, 461, List.of(3), List.of(), "본문 1", null, null);
        Section s2 = new Section(5, "폴링", 461, 720, List.of(), List.of(), "본문 2", "<svg/>", "/public/x");
        return new NoteDto(7, "요약", FULL, "both", List.of(s1, s2));
    }

    @Test
    void placeholderBecomesFigureOfMatchingSectionAndTitleIsStripped() {
        String md = NoteExporter.portable(note(), new NoteExporter.Options(true, true, true));
        assertEquals(false, md.contains("# 1회차"));
        assertEquals(true, md.contains("![3쪽 · 00:00:02](slide:3)"));
        assertEquals(true, md.contains("## [00:07:41 ~ 00:12:00] 폴링\n\n![도식](figure:5)\n\n본문 2"));
    }

    @Test
    void optionsDropSlidesAndFigures() {
        String md = NoteExporter.portable(note(), new NoteExporter.Options(false, false, false));
        assertEquals(true, md.startsWith("# 1회차 I/O Systems"));
        assertEquals(false, md.contains("slide:"));
        assertEquals(false, md.contains("figure:"));
        assertEquals(false, md.contains("그림: 웹"));
    }
}
