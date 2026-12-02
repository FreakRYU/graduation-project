package kr.ac.khu.lecturenote.lms;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.TimeUnit;
import kr.ac.khu.lecturenote.common.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.util.FileSystemUtils;

/**
 * PPT · PPTX 강의자료를 LibreOffice(soffice --headless)로 PDF 로 바꾼다. 학교 자료는 PPTX 가 많아 필요하다.
 * app.office.soffice 로 실행 파일을 지정하거나, 흔한 설치 위치와 PATH 에서 찾는다.
 */
@Component
public class SlideConverter {

    private static final List<String> KNOWN = List.of(
            "C:/Program Files/LibreOffice/program/soffice.exe",
            "C:/Program Files (x86)/LibreOffice/program/soffice.exe",
            "/usr/bin/soffice", "/usr/lib/libreoffice/program/soffice",
            "/Applications/LibreOffice.app/Contents/MacOS/soffice");

    private final String configured;

    public SlideConverter(@Value("${app.office.soffice:}") String configured) {
        this.configured = configured;
    }

    Optional<String> soffice() {
        if (configured != null && !configured.isBlank()) {
            return Optional.of(configured);
        }
        for (String k : KNOWN) {
            if (Files.isExecutable(Path.of(k))) {
                return Optional.of(k);
            }
        }
        String path = System.getenv("PATH");
        if (path != null) {
            for (String dir : path.split(java.io.File.pathSeparator)) {
                for (String exe : List.of("soffice", "soffice.exe")) {
                    Path p = Path.of(dir, exe);
                    if (Files.isExecutable(p)) {
                        return Optional.of(p.toString());
                    }
                }
            }
        }
        return Optional.empty();
    }

    public byte[] toPdf(byte[] data, String format) {
        if (!"ppt".equals(format) && !"pptx".equals(format)) {
            throw ApiException.badRequest("only PPT/PPTX can be converted");
        }
        String exe = soffice().orElseThrow(() -> new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                "PPT/PPTX 를 PDF 로 바꾸려면 서버에 LibreOffice 가 필요하다 (app.office.soffice)"));
        Path dir = null;
        try {
            dir = Files.createTempDirectory("slides-");
            Path in = dir.resolve("slides." + format);
            Files.write(in, data);
            // 동시에 여러 변환이 돌아도 프로필이 잠기지 않게 변환마다 프로필을 따로 쓴다
            Process p = new ProcessBuilder(exe, "-env:UserInstallation=" + dir.resolve("profile").toUri(),
                    "--headless", "--norestore", "--convert-to", "pdf", "--outdir", dir.toString(), in.toString())
                    .redirectErrorStream(true).redirectOutput(dir.resolve("log.txt").toFile()).start();
            if (!p.waitFor(3, TimeUnit.MINUTES)) {
                p.destroyForcibly();
                throw new ApiException(HttpStatus.GATEWAY_TIMEOUT, "PDF conversion timed out");
            }
            Path out = dir.resolve("slides.pdf");
            if (p.exitValue() != 0 || !Files.exists(out)) {
                throw new ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "LibreOffice could not convert the slides");
            }
            return Files.readAllBytes(out);
        } catch (IOException e) {
            throw new IllegalStateException("PDF conversion failed", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("PDF conversion interrupted", e);
        } finally {
            if (dir != null) {
                try {
                    FileSystemUtils.deleteRecursively(dir);
                } catch (IOException ignored) {
                    // 임시 폴더 정리 실패는 무시한다
                }
            }
        }
    }
}
