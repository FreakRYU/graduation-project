package kr.ac.khu.lecturenote.export;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.commonmark.ext.gfm.tables.TableBlock;
import org.commonmark.ext.gfm.tables.TableCell;
import org.commonmark.ext.gfm.tables.TableHead;
import org.commonmark.ext.gfm.tables.TableRow;
import org.commonmark.ext.gfm.tables.TablesExtension;
import org.commonmark.node.BlockQuote;
import org.commonmark.node.BulletList;
import org.commonmark.node.Code;
import org.commonmark.node.Emphasis;
import org.commonmark.node.FencedCodeBlock;
import org.commonmark.node.HardLineBreak;
import org.commonmark.node.Heading;
import org.commonmark.node.HtmlBlock;
import org.commonmark.node.HtmlInline;
import org.commonmark.node.Image;
import org.commonmark.node.IndentedCodeBlock;
import org.commonmark.node.Link;
import org.commonmark.node.ListBlock;
import org.commonmark.node.ListItem;
import org.commonmark.node.Node;
import org.commonmark.node.OrderedList;
import org.commonmark.node.Paragraph;
import org.commonmark.node.SoftLineBreak;
import org.commonmark.node.StrongEmphasis;
import org.commonmark.node.Text;
import org.commonmark.node.ThematicBreak;
import org.commonmark.parser.Parser;

/**
 * 노트 마크다운 → 노션 블록 JSON.
 * 제목(#~###), 문단, 글머리표·번호 목록(2단계까지 중첩, 더 깊으면 2단계로 올린다), 코드, 인용, 구분선, 표,
 * 블록 수식($$…$$) · 인라인 수식($…$), 굵게·기울임·코드·링크, 이미지를 지원한다.
 * 노션 제한: 리치 텍스트 한 조각 2000자, 배열 100개.
 */
public final class NotionBlocks {

    static final int MAX_TEXT = 2000;
    static final int MAX_ARRAY = 100;
    private static final int MAX_DEPTH = 2;
    private static final Pattern INLINE_MATH = Pattern.compile("(?<![\\\\$])\\$([^$\\n]+?)\\$(?!\\$)");
    private static final Set<String> LANGS = Set.of("abap", "arduino", "bash", "basic", "c", "clojure", "coffeescript",
            "c++", "c#", "css", "dart", "diff", "docker", "elixir", "elm", "erlang", "flow", "fortran", "f#", "gherkin",
            "glsl", "go", "graphql", "groovy", "haskell", "html", "java", "javascript", "json", "julia", "kotlin", "latex",
            "less", "lisp", "livescript", "lua", "makefile", "markdown", "markup", "matlab", "mermaid", "nix",
            "objective-c", "ocaml", "pascal", "perl", "php", "plain text", "powershell", "prolog", "protobuf", "python",
            "r", "reason", "ruby", "rust", "sass", "scala", "scheme", "scss", "shell", "sql", "swift", "typescript",
            "vb.net", "verilog", "vhdl", "visual basic", "webassembly", "xml", "yaml");
    private static final Map<String, String> LANG_ALIAS = Map.of("cpp", "c++", "csharp", "c#", "js", "javascript",
            "ts", "typescript", "py", "python", "sh", "shell", "asm", "plain text", "nasm", "plain text", "text", "plain text",
            "yml", "yaml");

    /** 이미지 주소(slide:3, figure:2, https://…) → 노션 이미지 내용({"type":"file_upload",…} 등). null 이면 건너뛴다 */
    private final Function<String, Map<String, Object>> images;
    private final Parser parser = Parser.builder().extensions(List.of(TablesExtension.create())).build();

    public NotionBlocks(Function<String, Map<String, Object>> images) {
        this.images = images;
    }

    public List<Map<String, Object>> convert(String markdown) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Node n = parser.parse(markdown).getFirstChild(); n != null; n = n.getNext()) {
            block(n, out, 0);
        }
        return out;
    }

    // ------------------------------------------------------------ blocks

    private void block(Node n, List<Map<String, Object>> out, int depth) {
        if (n instanceof Heading h) {
            String type = "heading_" + Math.min(3, Math.max(1, h.getLevel()));
            out.add(block(type, Map.of("rich_text", inline(h))));
        } else if (n instanceof Paragraph p) {
            paragraph(p, out);
        } else if (n instanceof ListBlock list) {
            String type = list instanceof OrderedList ? "numbered_list_item" : "bulleted_list_item";
            for (Node item = list.getFirstChild(); item != null; item = item.getNext()) {
                if (item instanceof ListItem li) {
                    listItem(li, type, out, depth);
                }
            }
        } else if (n instanceof FencedCodeBlock c) {
            out.add(code(c.getLiteral(), c.getInfo()));
        } else if (n instanceof IndentedCodeBlock c) {
            out.add(code(c.getLiteral(), ""));
        } else if (n instanceof BlockQuote q) {
            List<Map<String, Object>> rt = new ArrayList<>();
            for (Node c = q.getFirstChild(); c != null; c = c.getNext()) {
                if (!rt.isEmpty()) {
                    rt.addAll(text("\n", Ann.NONE));
                }
                rt.addAll(inline(c));
            }
            out.add(block("quote", Map.of("rich_text", cap(rt))));
        } else if (n instanceof ThematicBreak) {
            out.add(block("divider", Map.of()));
        } else if (n instanceof TableBlock t) {
            table(t, out);
        } else if (n instanceof HtmlBlock h) {
            out.add(block("paragraph", Map.of("rich_text", cap(text(h.getLiteral().strip(), Ann.NONE)))));
        }
    }

    private void paragraph(Paragraph p, List<Map<String, Object>> out) {
        String literal = plainText(p).strip();
        if (literal.startsWith("$$") && literal.endsWith("$$") && literal.length() > 4) {
            out.add(block("equation", Map.of("expression", literal.substring(2, literal.length() - 2).strip())));
            return;
        }
        // 이미지는 문단에서 떼어 이미지 블록으로, 나머지 글자는 문단으로
        List<Map<String, Object>> rt = new ArrayList<>();
        for (Node c = p.getFirstChild(); c != null; c = c.getNext()) {
            if (c instanceof Image img) {
                flush(rt, out);
                Map<String, Object> content = images.apply(img.getDestination());
                if (content != null) {
                    Map<String, Object> image = new LinkedHashMap<>(content);
                    String alt = plainText(img);
                    if (!alt.isBlank()) {
                        image.put("caption", plain(alt));
                    }
                    out.add(block("image", image));
                }
            } else {
                rt.addAll(inline(c, Ann.NONE));
            }
        }
        flush(rt, out);
    }

    private void flush(List<Map<String, Object>> rt, List<Map<String, Object>> out) {
        boolean blank = rt.stream().allMatch(r -> r.get("text") instanceof Map<?, ?> t
                && String.valueOf(t.get("content")).isBlank());
        if (!rt.isEmpty() && !blank) {
            out.add(block("paragraph", Map.of("rich_text", cap(new ArrayList<>(rt)))));
        }
        rt.clear();
    }

    private void listItem(ListItem li, String type, List<Map<String, Object>> out, int depth) {
        List<Map<String, Object>> rt = new ArrayList<>();
        List<Map<String, Object>> children = new ArrayList<>();
        boolean first = true;
        for (Node c = li.getFirstChild(); c != null; c = c.getNext()) {
            if (first && c instanceof Paragraph p) {
                rt.addAll(inline(p));
            } else {
                block(c, children, depth + 1);
            }
            first = false;
        }
        Map<String, Object> content = new LinkedHashMap<>();
        content.put("rich_text", cap(rt));
        Map<String, Object> item = block(type, content);
        out.add(item);
        if (children.isEmpty()) {
            return;
        }
        if (depth < MAX_DEPTH) {
            content.put("children", children);
        } else {
            out.addAll(children);   // 노션은 한 요청에 2단계까지만 중첩을 받는다
        }
    }

    private Map<String, Object> code(String literal, String info) {
        String lang = info == null ? "" : info.strip().split("\\s+")[0].toLowerCase(Locale.ROOT);
        lang = LANG_ALIAS.getOrDefault(lang, lang);
        if (!LANGS.contains(lang)) {
            lang = "plain text";
        }
        String body = literal.endsWith("\n") ? literal.substring(0, literal.length() - 1) : literal;
        return block("code", Map.of("rich_text", cap(text(body, Ann.NONE)), "language", lang));
    }

    private void table(TableBlock t, List<Map<String, Object>> out) {
        List<Map<String, Object>> rows = new ArrayList<>();
        int width = 0;
        boolean header = false;
        for (Node sec = t.getFirstChild(); sec != null; sec = sec.getNext()) {
            header |= sec instanceof TableHead;
            for (Node r = sec.getFirstChild(); r != null; r = r.getNext()) {
                if (r instanceof TableRow row) {
                    List<Object> cells = new ArrayList<>();
                    for (Node c = row.getFirstChild(); c != null; c = c.getNext()) {
                        if (c instanceof TableCell cell) {
                            cells.add(cap(inline(cell)));
                        }
                    }
                    width = Math.max(width, cells.size());
                    rows.add(block("table_row", Map.of("cells", cells)));
                }
            }
        }
        for (Map<String, Object> r : rows) {   // 칸 수를 맞춘다
            @SuppressWarnings("unchecked")
            List<Object> cells = (List<Object>) ((Map<String, Object>) r.get("table_row")).get("cells");
            while (cells.size() < width) {
                cells.add(List.of());
            }
        }
        if (width == 0) {
            return;
        }
        Map<String, Object> content = new LinkedHashMap<>();
        content.put("table_width", width);
        content.put("has_column_header", header);
        content.put("has_row_header", false);
        content.put("children", rows.subList(0, Math.min(rows.size(), MAX_ARRAY)));
        out.add(block("table", content));
    }

    // ------------------------------------------------------------ inline

    private record Ann(boolean bold, boolean italic, boolean code, String link) {
        static final Ann NONE = new Ann(false, false, false, null);
    }

    private List<Map<String, Object>> inline(Node parent) {
        List<Map<String, Object>> rt = new ArrayList<>();
        for (Node c = parent.getFirstChild(); c != null; c = c.getNext()) {
            rt.addAll(inline(c, Ann.NONE));
        }
        return rt;
    }

    private List<Map<String, Object>> inline(Node n, Ann a) {
        List<Map<String, Object>> rt = new ArrayList<>();
        if (n instanceof Text t) {
            rt.addAll(withMath(t.getLiteral(), a));
        } else if (n instanceof Code c) {
            rt.addAll(text(c.getLiteral(), new Ann(a.bold, a.italic, true, a.link)));
        } else if (n instanceof SoftLineBreak) {
            rt.addAll(text(" ", a));
        } else if (n instanceof HardLineBreak) {
            rt.addAll(text("\n", a));
        } else if (n instanceof HtmlInline h) {
            if (h.getLiteral().matches("(?i)<br\\s*/?>")) {
                rt.addAll(text("\n", a));
            }
        } else if (n instanceof Image img) {
            rt.addAll(text(plainText(img), a));   // 목록·표 안의 이미지는 글자로만
        } else {
            Ann next = a;
            if (n instanceof StrongEmphasis) {
                next = new Ann(true, a.italic, a.code, a.link);
            } else if (n instanceof Emphasis) {
                next = new Ann(a.bold, true, a.code, a.link);
            } else if (n instanceof Link l && l.getDestination().matches("(?i)https?://.+")) {
                next = new Ann(a.bold, a.italic, a.code, l.getDestination());
            }
            for (Node c = n.getFirstChild(); c != null; c = c.getNext()) {
                rt.addAll(inline(c, next));
            }
        }
        return rt;
    }

    private List<Map<String, Object>> withMath(String s, Ann a) {
        List<Map<String, Object>> rt = new ArrayList<>();
        Matcher m = INLINE_MATH.matcher(s);
        int last = 0;
        while (m.find()) {
            rt.addAll(text(s.substring(last, m.start()), a));
            rt.add(Map.of("type", "equation", "equation", Map.of("expression", m.group(1).strip())));
            last = m.end();
        }
        rt.addAll(text(s.substring(last), a));
        return rt;
    }

    private static List<Map<String, Object>> text(String s, Ann a) {
        List<Map<String, Object>> rt = new ArrayList<>();
        for (int i = 0; i < s.length(); i += MAX_TEXT) {
            Map<String, Object> t = new LinkedHashMap<>();
            t.put("content", s.substring(i, Math.min(s.length(), i + MAX_TEXT)));
            if (a.link != null) {
                t.put("link", Map.of("url", a.link));
            }
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("type", "text");
            r.put("text", t);
            if (a.bold || a.italic || a.code) {
                r.put("annotations", Map.of("bold", a.bold, "italic", a.italic, "code", a.code));
            }
            rt.add(r);
        }
        return rt;
    }

    public static List<Map<String, Object>> plain(String s) {
        return cap(text(s, Ann.NONE));
    }

    /** 리치 텍스트 100개 제한: 넘치면 나머지를 마지막 조각에 글자로 붙인다 */
    private static List<Map<String, Object>> cap(List<Map<String, Object>> rt) {
        if (rt.size() <= MAX_ARRAY) {
            return rt;
        }
        StringBuilder rest = new StringBuilder();
        for (Map<String, Object> r : rt.subList(MAX_ARRAY - 1, rt.size())) {
            if (r.get("text") instanceof Map<?, ?> t) {
                rest.append(t.get("content"));
            } else if (r.get("equation") instanceof Map<?, ?> e) {
                rest.append('$').append(e.get("expression")).append('$');
            }
        }
        List<Map<String, Object>> out = new ArrayList<>(rt.subList(0, MAX_ARRAY - 1));
        String tail = rest.length() > MAX_TEXT ? rest.substring(0, MAX_TEXT) : rest.toString();
        out.addAll(text(tail, Ann.NONE));
        return out;
    }

    private static Map<String, Object> block(String type, Map<String, Object> content) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("object", "block");
        b.put("type", type);
        b.put(type, content);
        return b;
    }

    private static String plainText(Node n) {
        StringBuilder sb = new StringBuilder();
        collect(n, sb);
        return sb.toString();
    }

    private static void collect(Node n, StringBuilder sb) {
        for (Node c = n.getFirstChild(); c != null; c = c.getNext()) {
            if (c instanceof Text t) {
                sb.append(t.getLiteral());
            } else if (c instanceof Code code) {
                sb.append(code.getLiteral());
            } else if (c instanceof SoftLineBreak || c instanceof HardLineBreak) {
                sb.append('\n');
            } else {
                collect(c, sb);
            }
        }
    }

    /** 위에서부터 블록 수(중첩 포함)가 limit 를 넘지 않게, 최상위 100개 이하로 나눈다 */
    public static List<List<Map<String, Object>>> batches(List<Map<String, Object>> blocks, int limit) {
        List<List<Map<String, Object>>> out = new ArrayList<>();
        List<Map<String, Object>> cur = new ArrayList<>();
        int count = 0;
        for (Map<String, Object> b : blocks) {
            int n = count(b);
            if (!cur.isEmpty() && (cur.size() >= MAX_ARRAY || count + n > limit)) {
                out.add(cur);
                cur = new ArrayList<>();
                count = 0;
            }
            cur.add(b);
            count += n;
        }
        if (!cur.isEmpty()) {
            out.add(cur);
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    private static int count(Map<String, Object> b) {
        int n = 1;
        Object content = b.get(String.valueOf(b.get("type")));
        if (content instanceof Map<?, ?> c && c.get("children") instanceof List<?> kids) {
            for (Object k : kids) {
                n += count((Map<String, Object>) k);
            }
        }
        return n;
    }
}
