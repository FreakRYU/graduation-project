package kr.ac.khu.lecturenote.lms;

import org.springframework.stereotype.Component;

/** CanvasClient 를 만든다. 테스트에서 가짜 Canvas 로 바꿔 끼울 수 있게 빈으로 둔다. */
@Component
public class CanvasClientFactory {

    public CanvasClient create(String baseUrl, String token) {
        return CanvasClient.create(baseUrl, token);
    }
}
