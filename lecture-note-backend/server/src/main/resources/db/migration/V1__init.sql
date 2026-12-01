-- 전체 스키마는 Spring(Flyway)이 관리한다.
-- users/courses/lectures/jobs 는 서버가, 나머지 산출물 테이블은 AI 워커가 쓴다.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE users (
    id            BIGSERIAL PRIMARY KEY,
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    display_name  VARCHAR(100) NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- 과목 (예: 신호및시스템)
CREATE TABLE courses (
    id         BIGSERIAL PRIMARY KEY,
    owner_id   BIGINT       NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title      VARCHAR(200) NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- 강의 회차 (녹음 1개 + 강의자료 PDF 0~1개)
CREATE TABLE lectures (
    id         BIGSERIAL PRIMARY KEY,
    course_id  BIGINT       NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
    session_no INT          NOT NULL,
    title      VARCHAR(200) NOT NULL,
    audio_path VARCHAR(500) NOT NULL,
    pdf_path   VARCHAR(500),
    status     VARCHAR(20)  NOT NULL DEFAULT 'UPLOADED', -- UPLOADED / PROCESSING / READY / FAILED
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    UNIQUE (course_id, session_no)
);

-- 노트 생성 작업 (업로드 후 1회, 재실행 가능)
CREATE TABLE jobs (
    id          BIGSERIAL PRIMARY KEY,
    lecture_id  BIGINT      NOT NULL REFERENCES lectures (id) ON DELETE CASCADE,
    status      VARCHAR(20) NOT NULL DEFAULT 'QUEUED', -- QUEUED / RUNNING / DONE / FAILED
    stage       VARCHAR(40),
    progress    REAL        NOT NULL DEFAULT 0,
    message     TEXT,
    options     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at  TIMESTAMPTZ,
    finished_at TIMESTAMPTZ
);
CREATE INDEX jobs_lecture_idx ON jobs (lecture_id, id DESC);

-- ===== AI 워커 산출물 =====

-- 타임스탬프 전사 (줄 번호 = 시간대 분류 단계의 기준)
CREATE TABLE transcript_lines (
    lecture_id BIGINT NOT NULL REFERENCES lectures (id) ON DELETE CASCADE,
    line_no    INT    NOT NULL,
    start_sec  REAL   NOT NULL,
    end_sec    REAL   NOT NULL,
    text       TEXT   NOT NULL,
    PRIMARY KEY (lecture_id, line_no)
);

-- PDF 쪽별 텍스트
CREATE TABLE pdf_pages (
    lecture_id BIGINT      NOT NULL REFERENCES lectures (id) ON DELETE CASCADE,
    page_no    INT         NOT NULL,
    text       TEXT        NOT NULL,
    source     VARCHAR(10) NOT NULL DEFAULT 'text', -- text / vision / empty
    PRIMARY KEY (lecture_id, page_no)
);

-- 구간(시간대)별 노트
CREATE TABLE note_sections (
    lecture_id BIGINT       NOT NULL REFERENCES lectures (id) ON DELETE CASCADE,
    ord        INT          NOT NULL,
    title      VARCHAR(300) NOT NULL,
    start_line INT          NOT NULL,
    end_line   INT          NOT NULL,
    start_sec  REAL         NOT NULL,
    end_sec    REAL         NOT NULL,
    pages      INT[]        NOT NULL DEFAULT '{}',
    markdown   TEXT         NOT NULL,
    svg        TEXT,
    PRIMARY KEY (lecture_id, ord)
);

-- 회차 전체 노트 (구간 노트 병합 + 전체 요약)
CREATE TABLE lecture_notes (
    lecture_id BIGINT PRIMARY KEY REFERENCES lectures (id) ON DELETE CASCADE,
    summary_md TEXT        NOT NULL,
    full_md    TEXT        NOT NULL,
    meta       JSONB       NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RAG 검색 단위. tokens 는 형태소 분석 결과를 공백으로 이은 문자열
CREATE TABLE chunks (
    id         BIGSERIAL PRIMARY KEY,
    course_id  BIGINT      NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
    lecture_id BIGINT      NOT NULL REFERENCES lectures (id) ON DELETE CASCADE,
    session_no INT         NOT NULL,
    kind       VARCHAR(10) NOT NULL, -- note / page
    start_sec  REAL,
    end_sec    REAL,
    page_no    INT,
    title      VARCHAR(300),
    content    TEXT        NOT NULL,
    tokens     TEXT        NOT NULL,
    embedding  vector(1024) NOT NULL,
    tsv        tsvector GENERATED ALWAYS AS (to_tsvector('simple', tokens)) STORED
);
CREATE INDEX chunks_course_idx ON chunks (course_id);
CREATE INDEX chunks_lecture_idx ON chunks (lecture_id);
CREATE INDEX chunks_tsv_idx ON chunks USING gin (tsv);
CREATE INDEX chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);
