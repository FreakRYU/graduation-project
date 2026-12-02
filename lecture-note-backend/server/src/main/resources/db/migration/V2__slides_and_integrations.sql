-- 시간대별 슬라이드: [{"page": 3, "start": 750.0, "end": 812.5}, ...] (그 시간대에 띄워져 있던 PDF 쪽과 시각)
ALTER TABLE note_sections ADD COLUMN slides JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 외부 서비스 연동 (Canvas LMS, 노션). 토큰은 서버 키로 AES-GCM 암호화해 저장한다
CREATE TABLE integrations (
    user_id    BIGINT       NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       VARCHAR(20)  NOT NULL, -- canvas / notion
    base_url   VARCHAR(500),          -- canvas: https://e-campus.khu.ac.kr
    token_enc  TEXT         NOT NULL,
    token_hint VARCHAR(8)   NOT NULL, -- 화면 표시용 끝 4자리
    extra      JSONB        NOT NULL DEFAULT '{}'::jsonb, -- notion: {"parentPageId": "..."}
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, kind)
);
