package kr.ac.khu.lecturenote.export;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class NotionBlocksTest {

    private final NotionBlocks conv = new NotionBlocks(dest -> dest.startsWith("slide:")
            ? Map.of("type", "file_upload", "file_upload", Map.of("id", "up-" + dest.substring(6))) : null);

    @SuppressWarnings("unchecked")
    private static Map<String, Object> body(Map<String, Object> block) {
        return (Map<String, Object>) block.get(block.get("type"));
    }

    @SuppressWarnings("unchecked")
    private static String text(Map<String, Object> block) {
        StringBuilder sb = new StringBuilder();
        for (Map<String, Object> r : (List<Map<String, Object>>) body(block).get("rich_text")) {
            Object t = r.get("text");
            sb.append(t instanceof Map<?, ?> m ? m.get("content") : "$" + ((Map<String, Object>) r.get("equation")).get("expression") + "$");
        }
        return sb.toString();
    }

    @Test
    void sectionWithSlidesBecomesHeadingImagesAndText() {
        String md = """
                ## [00:00:02 ~ 00:07:41] 버스 구조

                ![3쪽 · 00:00:02](slide:3)
                ![4쪽 · 00:03:10](slide:4)

                **PCI 버스**는 `GPU` 를 연결한다. 대역폭 $B = 2f$ 가 크다.
                """;
        List<Map<String, Object>> b = conv.convert(md);
        assertEquals(List.of("heading_2", "image", "image", "paragraph"), b.stream().map(x -> x.get("type")).toList());
        assertEquals("[00:00:02 ~ 00:07:41] 버스 구조", text(b.get(0)));
        assertEquals(Map.of("id", "up-3"), body(b.get(1)).get("file_upload"));
        assertTrue(body(b.get(1)).containsKey("caption"));
        assertEquals("PCI 버스는 GPU 를 연결한다. 대역폭 $B = 2f$ 가 크다.", text(b.get(3)));
        @SuppressWarnings("unchecked")
        Map<String, Object> bold = ((List<Map<String, Object>>) body(b.get(3)).get("rich_text")).get(0);
        assertEquals(true, ((Map<?, ?>) bold.get("annotations")).get("bold"));
    }

    @Test
    void nestedListsKeepTwoLevelsThenFlatten() {
        String md = """
                - 하나
                  - 둘
                    - 셋
                      - 넷
                """;
        List<Map<String, Object>> b = conv.convert(md);
        assertEquals(1, b.size());
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> l2 = (List<Map<String, Object>>) body(b.get(0)).get("children");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> l3 = (List<Map<String, Object>>) body(l2.get(0)).get("children");
        assertEquals("셋", text(l3.get(0)));
        assertNull(body(l3.get(0)).get("children"));      // 4단계는 3단계 옆으로 올린다
        assertEquals("넷", text(l3.get(1)));
    }

    @Test
    void codeEquationTableDividerAndUnknownImage() {
        String md = """
                ```cpp
                int main() {}
                ```

                $$
                \\omega = 2 \\pi f
                $$

                | 방식 | 특징 |
                |---|---|
                | 폴링 | CPU 가 계속 확인 |

                ---

                ![도식](figure:2)
                """;
        List<Map<String, Object>> b = conv.convert(md);
        assertEquals(List.of("code", "equation", "table", "divider"), b.stream().map(x -> x.get("type")).toList());
        assertEquals("c++", body(b.get(0)).get("language"));
        assertEquals("\\omega = 2 \\pi f", body(b.get(1)).get("expression"));
        assertEquals(2, body(b.get(2)).get("table_width"));
        assertEquals(true, body(b.get(2)).get("has_column_header"));
    }

    @Test
    void longTextIsSplitAndBatchesRespectLimits() {
        String md = "가".repeat(4500);
        Map<String, Object> p = conv.convert(md).get(0);
        assertEquals(3, ((List<?>) body(p).get("rich_text")).size());

        List<Map<String, Object>> many = IntStream.range(0, 250).mapToObj(i -> conv.convert("문단 " + i).get(0)).toList();
        List<List<Map<String, Object>>> parts = NotionBlocks.batches(many, 900);
        assertEquals(List.of(100, 100, 50), parts.stream().map(List::size).toList());
        assertFalse(parts.isEmpty());
    }

    @Test
    void pageIdFromLinkOrUuid() {
        String id = "1a2b3c4d5e6f40718293a4b5c6d7e8f9";
        String want = "1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9";
        assertEquals(want, NotionClient.pageId("https://www.notion.so/workspace/%EA%B0%95%EC%9D%98-" + id + "?pvs=4"));
        assertEquals(want, NotionClient.pageId(want));
        assertEquals(want, NotionClient.pageId(id));
    }
}
