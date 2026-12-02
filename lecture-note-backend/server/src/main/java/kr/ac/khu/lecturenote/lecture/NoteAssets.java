package kr.ac.khu.lecturenote.lecture;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import kr.ac.khu.lecturenote.common.Secrets;
import kr.ac.khu.lecturenote.config.AppProperties;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 노트에 붙는 이미지(시간대별 슬라이드 JPEG, 도구로 그린 도식 SVG)의 위치와 공개 주소.
 * 주소는 서명이 붙은 /public/... 경로라 로그인 없이 열린다 (img 태그, velog·노션으로 내보낸 글에서도 보이게).
 */
@Service
public class NoteAssets {

    private final StorageService storage;
    private final Secrets secrets;
    private final JdbcClient jdbc;
    private final String publicBase;

    public NoteAssets(StorageService storage, Secrets secrets, JdbcClient jdbc, AppProperties props) {
        this.storage = storage;
        this.secrets = secrets;
        this.jdbc = jdbc;
        this.publicBase = props.publicBaseUrl();
    }

    public Path slideFile(long lectureId, int page) {
        return storage.root().resolve("lectures").resolve(String.valueOf(lectureId)).resolve("slides")
                .resolve(page + ".jpg");
    }

    public boolean hasSlide(long lectureId, int page) {
        return Files.isRegularFile(slideFile(lectureId, page));
    }

    public Optional<String> figureSvg(long lectureId, int ord) {
        return jdbc.sql("SELECT svg FROM note_sections WHERE lecture_id = ? AND ord = ? AND svg IS NOT NULL")
                .param(lectureId).param(ord).query(String.class).optional();
    }

    /** 서버 기준 상대 경로 (웹 화면용) */
    public String slidePath(long lectureId, int page) {
        return "/public/lectures/" + lectureId + "/slides/" + page + ".jpg?sig=" + secrets.sign(slideKey(lectureId, page));
    }

    public String figurePath(long lectureId, int ord) {
        return "/public/lectures/" + lectureId + "/figures/" + ord + ".svg?sig=" + secrets.sign(figureKey(lectureId, ord));
    }

    /** 내보내기용 절대 주소 (app.public-base-url 기준) */
    public String absolute(String path) {
        return publicBase + path;
    }

    static String slideKey(long lectureId, int page) {
        return "slide/" + lectureId + "/" + page;
    }

    static String figureKey(long lectureId, int ord) {
        return "figure/" + lectureId + "/" + ord;
    }

    boolean verifySlide(long lectureId, int page, String sig) {
        return secrets.verify(slideKey(lectureId, page), sig);
    }

    boolean verifyFigure(long lectureId, int ord, String sig) {
        return secrets.verify(figureKey(lectureId, ord), sig);
    }
}
