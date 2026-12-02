package kr.ac.khu.lecturenote.lecture;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import java.util.Set;
import kr.ac.khu.lecturenote.common.ApiException;
import kr.ac.khu.lecturenote.config.AppProperties;
import org.springframework.stereotype.Service;
import org.springframework.util.FileSystemUtils;
import org.springframework.web.multipart.MultipartFile;

/** 업로드 파일을 STORAGE_ROOT/lectures/{id}/ 아래에 저장한다. 워커도 같은 루트를 본다. */
@Service
public class StorageService {

    static final Set<String> AUDIO_EXT = Set.of("mp3", "m4a", "wav", "aac", "ogg", "opus", "flac", "webm", "mp4");

    private final Path root;

    public StorageService(AppProperties props) throws IOException {
        this.root = Path.of(props.storageRoot()).toAbsolutePath().normalize();
        Files.createDirectories(root);
    }

    public Path root() {
        return root;
    }

    /** @return STORAGE_ROOT 기준 상대 경로 (항상 '/' 구분자) */
    public String saveAudio(long lectureId, MultipartFile file) {
        String ext = extension(file.getOriginalFilename());
        if (!AUDIO_EXT.contains(ext)) {
            throw ApiException.badRequest("unsupported audio format: " + ext);
        }
        return save(lectureId, "audio." + ext, file);
    }

    public String savePdf(long lectureId, MultipartFile file) {
        if (!"pdf".equals(extension(file.getOriginalFilename()))) {
            throw ApiException.badRequest("slides must be a PDF");
        }
        return save(lectureId, "slides.pdf", file);
    }

    /** LMS 등에서 받아 온 PDF 바이트를 저장한다 */
    public String savePdf(long lectureId, byte[] data) {
        if (data.length < 5 || !new String(data, 0, 5, java.nio.charset.StandardCharsets.US_ASCII).equals("%PDF-")) {
            throw ApiException.badRequest("downloaded file is not a PDF");
        }
        String rel = "lectures/" + lectureId + "/slides.pdf";
        Path target = root.resolve(rel).normalize();
        try {
            Files.createDirectories(target.getParent());
            Files.write(target, data);
        } catch (IOException e) {
            throw new IllegalStateException("failed to store " + rel, e);
        }
        return rel;
    }

    public void deleteLecture(long lectureId) {
        try {
            FileSystemUtils.deleteRecursively(root.resolve("lectures").resolve(String.valueOf(lectureId)));
        } catch (IOException ignored) {
            // 파일 정리는 실패해도 DB 삭제는 진행한다
        }
    }

    private String save(long lectureId, String name, MultipartFile file) {
        String rel = "lectures/" + lectureId + "/" + name;
        Path target = root.resolve(rel).normalize();
        try (InputStream in = file.getInputStream()) {
            Files.createDirectories(target.getParent());
            Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            throw new IllegalStateException("failed to store " + rel, e);
        }
        return rel;
    }

    static String extension(String filename) {
        if (filename == null) {
            return "";
        }
        int dot = filename.lastIndexOf('.');
        return dot < 0 ? "" : filename.substring(dot + 1).toLowerCase(Locale.ROOT);
    }
}
