package kr.ac.khu.lecturenote.export;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.config.AppProperties;
import kr.ac.khu.lecturenote.lecture.NoteAssets;
import kr.ac.khu.lecturenote.lecture.NoteQueryService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 노트를 밖으로 내보낸다.
 * - 마크다운(velog 등): 슬라이드·도식 자리를 서명된 공개 이미지 주소로 바꾼다
 * - 노션: 마크다운을 블록으로 바꾸고, 이미지는 노션에 직접 올린다 (서버가 공개 주소가 아니어도 된다)
 */
@Service
public class NoteExporter {

    public record Options(boolean slides, boolean figures, boolean stripTitle) {
    }

    /** 저장된 노트 대신 보낼 제목·글·사진(data URL). 비어 있으면 저장된 것을 쓴다 */
    public record Edited(String title, String markdown, List<String> photos) {
        static final Edited NONE = new Edited(null, null, null);
    }

    public record NotionResult(String pageId, String url, int blocks, int images) {
    }

    /** 워커가 쓰는 자리 표시 (pipeline.merge) */
    static final String FIGURE_PLACEHOLDER = "*(그림: 웹 화면에서 표시)*";
    private static final Pattern SLIDE_IMG = Pattern.compile("!\\[([^\\]]*)\\]\\(slide:(\\d+)\\)");
    private static final Pattern FIGURE_IMG = Pattern.compile("!\\[([^\\]]*)\\]\\(figure:(\\d+)\\)");
    private static final Pattern DATA_IMG = Pattern.compile("data:image/(jpeg|png|gif|webp);base64,");
    private static final Pattern SECTION_HEADING = Pattern.compile("^## \\[");

    private final JdbcClient jdbc;
    private final NoteQueryService notes;
    private final NoteAssets assets;
    private final AppProperties props;

    public NoteExporter(JdbcClient jdbc, NoteQueryService notes, NoteAssets assets, AppProperties props) {
        this.jdbc = jdbc;
        this.notes = notes;
        this.assets = assets;
        this.props = props;
    }

    public String title(long lectureId) {
        return jdbc.sql("""
                        SELECT c.title || ' · ' || l.session_no || '회차 ' || l.title
                        FROM lectures l JOIN courses c ON c.id = l.course_id WHERE l.id = ?""")
                .param(lectureId).query(String.class).single();
    }

    /**
     * 내보내기 공통 마크다운: 도식 자리 표시를 ![도식](figure:구간) 으로 바꾸고, 끈 항목은 지운다.
     * 이미지 주소는 slide:쪽 / figure:구간 그대로 둔다.
     */
    public String portable(long lectureId, Options o) {
        NoteQueryService.NoteDto note = notes.note(lectureId).orElseThrow(() -> ApiException.notFound("note"));
        return portable(note, o);
    }

    static String portable(NoteQueryService.NoteDto note, Options o) {
        List<Integer> ords = note.sections().stream().map(NoteQueryService.Section::ord).toList();
        StringBuilder out = new StringBuilder();
        int section = -1;
        boolean first = true;
        for (String line : note.fullMd().split("\n", -1)) {
            if (first && o.stripTitle() && line.startsWith("# ")) {
                first = false;
                continue;   // 노션·velog 는 제목을 따로 받는다
            }
            first = false;
            if (SECTION_HEADING.matcher(line).find()) {
                section++;
            }
            if (line.strip().equals(FIGURE_PLACEHOLDER)) {
                if (o.figures() && section >= 0 && section < ords.size()) {
                    out.append("![도식](figure:").append(ords.get(section)).append(")\n");
                }
                continue;
            }
            if (!o.slides() && SLIDE_IMG.matcher(line.strip()).matches()) {
                continue;
            }
            out.append(line).append('\n');
        }
        return out.toString().replaceAll("\n{3,}", "\n\n").strip() + "\n";
    }

    /** velog 등에 붙여 넣을 마크다운. 이미지는 공개 주소(app.public-base-url)로 */
    public String markdown(long lectureId, Options o) {
        String md = portable(lectureId, o);
        md = replace(SLIDE_IMG, md, m -> "![" + m.group(1) + "](" + assets.absolute(
                assets.slidePath(lectureId, Integer.parseInt(m.group(2)))) + ")");
        md = replace(FIGURE_IMG, md, m -> "![" + m.group(1) + "](" + assets.absolute(
                assets.figurePath(lectureId, Integer.parseInt(m.group(2)))) + ")");
        return md;
    }

    /** 노션 상위 페이지 아래에 새 페이지로 만든다 */
    public NotionResult toNotion(long lectureId, String token, String parentPageId, Options o, Edited edited) {
        return toNotion(lectureId, NotionClient.create(notionApi(props), token), parentPageId, o, edited);
    }

    public static String notionApi(AppProperties props) {
        String api = props.integrations().notionApi();
        return api == null || api.isBlank() ? "https://api.notion.com/v1" : api;
    }

    NotionResult toNotion(long lectureId, NotionClient notion, String parentPageId, Options o, Edited edited) {
        String md = blank(edited.markdown()) ? portable(lectureId, o) : edited.markdown();
        String title = blank(edited.title()) ? title(lectureId) : edited.title().strip();
        List<String> photos = edited.photos() == null ? List.of() : edited.photos();
        Map<String, String> uploaded = new HashMap<>();
        int[] images = {0};
        List<Map<String, Object>> blocks = new NotionBlocks(dest -> {
            String id = uploaded.computeIfAbsent(dest, d -> d.startsWith("photo:")
                    ? uploadPhoto(notion, d, photos) : upload(lectureId, notion, d));
            if (id == null || id.isEmpty()) {
                return null;
            }
            images[0]++;
            return Map.of("type", "file_upload", "file_upload", Map.of("id", id));
        }).convert(md);
        List<List<Map<String, Object>>> parts = NotionBlocks.batches(blocks, 900);
        Map<String, Object> page = notion.createPage(parentPageId, title,
                parts.isEmpty() ? List.of() : parts.get(0));
        String pageId = String.valueOf(page.get("id"));
        try {
            for (List<Map<String, Object>> part : parts.subList(Math.min(1, parts.size()), parts.size())) {
                notion.append(pageId, part);
            }
        } catch (ApiException e) {
            notion.trash(pageId);   // 반쯤 쓴 페이지가 남으면 다시 보낼 때 헷갈린다
            throw e;
        }
        return new NotionResult(pageId, String.valueOf(page.get("url")), blocks.size(), images[0]);
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }

    /** photo:0 → photos[0] (data:image/jpeg;base64,…) 을 올린다. 그림이 아니면 "" */
    static String uploadPhoto(NotionClient notion, String dest, List<String> photos) {
        int i;
        try {
            i = Integer.parseInt(dest.substring(6));
        } catch (NumberFormatException e) {
            return "";
        }
        Matcher m = i < 0 || i >= photos.size() ? null : DATA_IMG.matcher(photos.get(i));
        if (m == null || !m.lookingAt()) {
            return "";
        }
        byte[] data;
        try {
            data = Base64.getDecoder().decode(photos.get(i).substring(m.end()));
        } catch (IllegalArgumentException e) {
            return "";
        }
        String ext = m.group(1).equals("jpeg") ? "jpg" : m.group(1);
        return notion.upload("photo-" + (i + 1) + "." + ext, "image/" + m.group(1), data);
    }

    /** slide:3 / figure:2 → 노션 file_upload id. 없는 이미지는 "" */
    private String upload(long lectureId, NotionClient notion, String dest) {
        try {
            if (dest.startsWith("slide:")) {
                int page = Integer.parseInt(dest.substring(6));
                if (!assets.hasSlide(lectureId, page)) {
                    return "";
                }
                return notion.upload("slide-" + page + ".jpg", "image/jpeg",
                        Files.readAllBytes(assets.slideFile(lectureId, page)));
            }
            if (dest.startsWith("figure:")) {
                int ord = Integer.parseInt(dest.substring(7));
                return assets.figureSvg(lectureId, ord)
                        .map(svg -> notion.upload("figure-" + ord + ".svg", "image/svg+xml",
                                svg.getBytes(StandardCharsets.UTF_8)))
                        .orElse("");
            }
            return "";   // 외부 이미지는 노트에 없다
        } catch (IOException | NumberFormatException e) {
            throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "failed to read image " + dest);
        }
    }

    private static String replace(Pattern p, String s, java.util.function.Function<Matcher, String> f) {
        Matcher m = p.matcher(s);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            m.appendReplacement(sb, Matcher.quoteReplacement(f.apply(m)));
        }
        m.appendTail(sb);
        return sb.toString();
    }
}
