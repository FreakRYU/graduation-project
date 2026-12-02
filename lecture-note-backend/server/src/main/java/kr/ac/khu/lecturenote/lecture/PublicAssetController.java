package kr.ac.khu.lecturenote.lecture;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import kr.ac.khu.lecturenote.common.ApiException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 서명된 주소로 노트 이미지를 로그인 없이 내려준다 (SecurityConfig 에서 /public/** 허용). */
@RestController
public class PublicAssetController {

    private final NoteAssets assets;

    public PublicAssetController(NoteAssets assets) {
        this.assets = assets;
    }

    @GetMapping("/public/lectures/{lectureId}/slides/{page}.jpg")
    public ResponseEntity<byte[]> slide(@PathVariable long lectureId, @PathVariable int page,
                                        @RequestParam(required = false) String sig) throws IOException {
        if (!assets.verifySlide(lectureId, page, sig)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "bad signature");
        }
        if (!assets.hasSlide(lectureId, page)) {
            throw ApiException.notFound("slide");
        }
        return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG)
                .cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePublic())
                .body(Files.readAllBytes(assets.slideFile(lectureId, page)));
    }

    @GetMapping("/public/lectures/{lectureId}/figures/{ord}.svg")
    public ResponseEntity<byte[]> figure(@PathVariable long lectureId, @PathVariable int ord,
                                         @RequestParam(required = false) String sig) {
        if (!assets.verifyFigure(lectureId, ord, sig)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "bad signature");
        }
        String svg = assets.figureSvg(lectureId, ord).orElseThrow(() -> ApiException.notFound("figure"));
        return ResponseEntity.ok().contentType(MediaType.valueOf("image/svg+xml"))
                // SVG 를 직접 열어도 스크립트·외부 요청이 실행되지 않게 막는다 (글꼴은 data: 로 들어 있다)
                .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:")
                .header("X-Content-Type-Options", "nosniff")
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)))
                .body(svg.getBytes(StandardCharsets.UTF_8));
    }
}
