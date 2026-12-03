-- 이 작업에서 노트를 쓰는 데 실제로 답한 LLM: [{"provider": "google", "model": "gemini-2.5-flash", "calls": 12}, ...]
ALTER TABLE jobs ADD COLUMN models JSONB NOT NULL DEFAULT '[]'::jsonb;
