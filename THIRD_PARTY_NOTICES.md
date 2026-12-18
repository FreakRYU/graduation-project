# 오픈소스 고지 (Third-party notices)

다시노트는 [GNU Affero General Public License v3.0](LICENSE)으로 배포해요. 전체 소스는 https://github.com/FreakRYU/graduation-project 에 있어요.

설치 파일에는 아래 오픈소스가 함께 들어가요. 각 라이선스의 전문은 설치 폴더 안 각 패키지의 라이선스 파일(파이썬은 `resources/worker/python/Lib/site-packages/*.dist-info`, Node는 `node_modules/*/LICENSE`, Java 런타임은 `resources/jre/legal`)에 그대로 들어 있어요. Electron과 Chromium의 고지는 설치 폴더의 `LICENSE.electron.txt`, `LICENSES.chromium.html`에 있어요.

이 파일은 `desktop/scripts/notices.mjs`가 설치본 구성에서 자동으로 만들어요.

## 실행 환경

| 이름 | 버전 | 라이선스 |
|---|---|---|
| Electron (Chromium 포함) | 45.3.4 | MIT (Chromium: BSD-3-Clause 외 OR LICENSES.chromium.html) |
| Node.js | 24.2.0 | MIT 외 (Node.js LICENSE) |
| Java 런타임 (OpenJDK) | 25.0.3 | GPL-2.0-only WITH Classpath-exception-2.0 |
| CPython | 3.11 | PSF-2.0 |
| PostgreSQL (pgserver에 포함) |  | PostgreSQL License |
| pgvector |  | PostgreSQL License |

## AI 모델 (첫 설정 때 받아요)

| 이름 | 버전 | 라이선스 |
|---|---|---|
| Whisper large-v3-turbo (OpenAI) |  | MIT |
| BAAI/bge-m3 |  | MIT |
| BAAI/bge-reranker-v2-m3 |  | Apache-2.0 |

## 글꼴 · 아이콘

| 이름 | 버전 | 라이선스 |
|---|---|---|
| Pretendard |  | OFL-1.1 |
| Outfit (@fontsource/outfit) |  | OFL-1.1 |
| Microsoft Fluent Emoji |  | MIT |
| LobeHub Icons |  | MIT |

각 AI 회사의 로고는 해당 회사의 상표예요.

## 앱 화면 (React)

| 이름 | 버전 | 라이선스 |
|---|---|---|
| @fontsource/outfit | 5.3.0 | OFL-1.1 |
| dompurify | 3.4.18 | (MPL-2.0 OR Apache-2.0) |
| katex | 0.16.47 | MIT |
| marked | 18.2.1 | MIT |
| pdfjs-dist | 5.7.284 | Apache-2.0 |
| pretendard | 1.3.9 | OFL-1.1 |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| turndown | 7.2.5 | MIT |
| turndown-plugin-gfm | 1.0.2 | MIT |

## 무료 모델 게이트웨이 (freellmapi)

freellmapi (MIT, Copyright (c) 2026 Tashfeen Ahmed)와 그 의존성이에요.

| 이름 | 버전 | 라이선스 |
|---|---|---|
| @img/colour | 1.1.0 | MIT |
| @img/sharp-win32-x64 | 0.35.3 | Apache-2.0 AND LGPL-3.0-or-later |
| base64-js | 1.5.1 | MIT |
| better-sqlite3 | 12.10.0 | MIT |
| bindings | 1.5.0 | MIT |
| bl | 4.1.0 | MIT |
| buffer | 5.7.1 | MIT |
| chownr | 1.1.4 | ISC |
| decompress-response | 6.0.0 | MIT |
| deep-extend | 0.6.0 | MIT |
| detect-libc | 2.1.2 | Apache-2.0 |
| end-of-stream | 1.4.5 | MIT |
| expand-template | 2.0.3 | (MIT OR WTFPL) |
| file-uri-to-path | 1.0.0 | MIT |
| fs-constants | 1.0.0 | MIT |
| github-from-package | 0.0.0 | MIT |
| ieee754 | 1.2.1 | BSD-3-Clause |
| inherits | 2.0.4 | ISC |
| ini | 1.3.8 | ISC |
| mimic-response | 3.1.0 | MIT |
| minimist | 1.2.8 | MIT |
| mkdirp-classic | 0.5.3 | MIT |
| napi-build-utils | 2.0.0 | MIT |
| node-abi | 3.92.0 | MIT |
| once | 1.4.0 | ISC |
| prebuild-install | 7.1.3 | MIT |
| pump | 3.0.4 | MIT |
| rc | 1.2.8 | (BSD-2-Clause OR MIT OR Apache-2.0) |
| readable-stream | 3.6.2 | MIT |
| safe-buffer | 5.2.1 | MIT |
| semver | 7.8.1 | ISC |
| semver | 6.3.1 | ISC |
| semver | 7.8.5 | ISC |
| sharp | 0.35.3 | Apache-2.0 |
| simple-concat | 1.0.1 | MIT |
| simple-get | 4.0.1 | MIT |
| string_decoder | 1.3.0 | MIT |
| strip-json-comments | 2.0.1 | MIT |
| strip-json-comments | 3.1.1 | MIT |
| tar-fs | 2.1.4 | MIT |
| tar-stream | 2.2.0 | MIT |
| tunnel-agent | 0.6.0 | Apache-2.0 |
| util-deprecate | 1.0.2 | MIT |
| wrappy | 1.0.2 | ISC |

## 그림 그리기 (worker/render)

| 이름 | 버전 | 라이선스 |
|---|---|---|
| @asamuzakjp/css-color | 3.2.0 | MIT |
| @csstools/color-helpers | 5.1.0 | MIT-0 |
| @csstools/css-calc | 2.1.4 | MIT |
| @csstools/css-color-parser | 3.1.0 | MIT |
| @csstools/css-parser-algorithms | 3.0.5 | MIT |
| @csstools/css-tokenizer | 3.0.4 | MIT |
| agent-base | 7.1.4 | MIT |
| cssstyle | 4.6.0 | MIT |
| data-urls | 5.0.0 | MIT |
| debug | 4.4.3 | MIT |
| decimal.js | 10.6.0 | MIT |
| entities | 8.1.0 | BSD-2-Clause |
| entities | 6.0.1 | BSD-2-Clause |
| html-encoding-sniffer | 4.0.0 | MIT |
| http-proxy-agent | 7.0.2 | MIT |
| https-proxy-agent | 7.0.6 | MIT |
| iconv-lite | 0.6.3 | MIT |
| is-potential-custom-element-name | 1.0.1 | MIT |
| jsdom | 26.1.0 | MIT |
| lru-cache | 10.4.3 | ISC |
| ms | 2.1.3 | MIT |
| nwsapi | 2.2.28 | MIT |
| parse5 | 7.3.0 | MIT |
| punycode | 2.3.1 | MIT |
| rrweb-cssom | 0.8.0 | MIT |
| safer-buffer | 2.1.2 | MIT |
| saxes | 6.0.0 | ISC |
| symbol-tree | 3.2.4 | MIT |
| tldts | 6.1.86 | MIT |
| tldts-core | 6.1.86 | MIT |
| tough-cookie | 5.1.2 | BSD-3-Clause |
| tr46 | 5.1.1 | MIT |
| w3c-xmlserializer | 5.0.0 | MIT |
| webidl-conversions | 7.0.0 | BSD-2-Clause |
| whatwg-encoding | 3.1.1 | MIT |
| whatwg-mimetype | 4.0.0 | MIT |
| whatwg-url | 14.2.0 | MIT |
| ws | 8.23.1 | MIT |
| xml-name-validator | 5.0.0 | Apache-2.0 |
| xmlchars | 2.2.0 | MIT |

## AI 워커 (Python 패키지 114개)

PDF 처리에 쓰는 PyMuPDF·pymupdf4llm은 AGPL-3.0이라, 다시노트 전체도 AGPL-3.0으로 배포해요.

| 이름 | 버전 | 라이선스 |
|---|---|---|
| aiohappyeyeballs | 2.7.1 | PSF-2.0 |
| aiohttp | 3.14.5 | Apache-2.0 AND MIT |
| aiosignal | 1.4.0 | Apache 2.0 |
| annotated-doc | 0.0.7 | MIT |
| annotated-types | 0.8.0 | MIT |
| anyio | 4.16.0 | MIT |
| attrs | 26.1.0 | MIT |
| av | 18.1.1 | BSD-3-Clause |
| boto3 | 1.44.16 | Apache-2.0 |
| botocore | 1.44.16 | Apache-2.0 |
| brotli | 1.2.1 | MIT |
| certifi | 2026.11.20 | MPL-2.0 |
| charset-normalizer | 3.5.3 | MIT |
| click | 8.5.1 | BSD-3-Clause |
| cloudpickle | 3.1.3 | BSD-3-Clause |
| colorama | 0.4.6 | BSD License |
| ctranslate2 | 4.9.1 | MIT |
| fastapi | 0.165.0 | MIT |
| fasteners | 0.20 | Apache-2.0 |
| faster-whisper | 1.2.1 | MIT |
| fastuuid | 0.14.0 | BSD License |
| filelock | 4.3.2 | MIT |
| flatbuffers | 25.12.19 | Apache 2.0 |
| fonttools | 4.69.1 | MIT |
| frozenlist | 1.8.0 | Apache-2.0 |
| fsspec | 2026.9.0 | BSD-3-Clause |
| h11 | 0.16.0 | MIT |
| h2 | 4.4.1 | MIT |
| hf-xet | 1.8.0 | Apache-2.0 |
| hpack | 4.2.0 | MIT |
| httpcore | 1.0.9 | BSD-3-Clause |
| httpcore2 | 2.17.0 | BSD-3-Clause |
| httptools | 0.9.0 | MIT |
| httpx | 0.29.0 | BSD-3-Clause |
| httpx2 | 2.17.0 | BSD-3-Clause |
| huggingface_hub | 2.5.0 | Apache-2.0 |
| hyperframe | 6.1.0 | The MIT License (MIT) |
| idna | 3.20 | BSD-3-Clause |
| importlib_metadata | 8.9.0 | Apache-2.0 |
| Jinja2 | 3.1.6 | BSD License |
| jiter | 0.19.0 | MIT |
| jmespath | 1.1.0 | MIT |
| joblib | 1.6.0 | BSD-3-Clause |
| jsonschema | 4.26.0 | MIT |
| jsonschema-specifications | 2025.9.1 | MIT |
| kiwipiepy | 0.25.1 | Apache-2.0 |
| kiwipiepy_model | 0.25.0 | Apache-2.0 |
| litellm | 1.111.1 | MIT |
| Markdown | 3.7 | BSD 3-Clause License |
| markdown-it-py | 4.3.0 | MIT License |
| MarkupSafe | 3.0.4 | BSD-3-Clause |
| mdurl | 0.1.2 | MIT License |
| mpmath | 1.3.0 | BSD |
| multidict | 7.2.1 | Apache-2.0 |
| narwhals | 2.30.0 | MIT |
| networkx | 3.6.1 | BSD-3-Clause |
| numpy | 2.4.6 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 |
| onnxruntime | 1.32.0 | MIT License |
| openai | 3.61.0 | Apache-2.0 |
| opentelemetry-api | 1.45.2 | Apache-2.0 |
| packaging | 26.4 | Apache-2.0 OR BSD-2-Clause |
| pgserver | 0.1.4 | Apache-2.0 |
| pgvector | 0.5.1 | MIT |
| platformdirs | 4.14.9 | MIT |
| propcache | 0.5.4 | Apache-2.0 |
| protobuf | 7.36.2 | 3-Clause BSD License |
| psutil | 7.2.2 | BSD-3-Clause |
| psycopg | 3.3.9 | LGPL-3.0-only |
| psycopg-binary | 3.3.9 | LGPL-3.0-only |
| psycopg-pool | 3.3.3 | LGPL-3.0-only |
| pydantic | 2.14.4 | MIT |
| pydantic_core | 2.50.5 | MIT |
| pydantic-settings | 2.16.3 | MIT |
| Pygments | 2.21.0 | BSD-2-Clause |
| pymupdf | 2.2 | Dual Licensed - GNU AFFERO GPL 3.0 or Artifex Commercial License |
| pymupdf_layout | 2.2 | AGPL-3.0 (PyMuPDF와 같음) |
| pymupdf4llm | 2.2 | AGPL-3.0 (PyMuPDF와 같음) |
| python-dateutil | 2.9.0.post0 | Dual License |
| python-dotenv | 1.2.4 | BSD-3-Clause |
| PyYAML | 6.0.4 | MIT |
| referencing | 0.37.0 | MIT |
| regex | 2026.11.30 | Apache-2.0 AND CNRI-Python |
| requests | 2.34.2 | Apache-2.0 |
| rich | 15.0.0 | MIT |
| rpds-py | 2026.9.1 | MIT |
| s3transfer | 0.19.3 | Apache License 2.0 |
| safetensors | 0.8.0 | Apache Software License |
| scikit-learn | 1.9.1 | BSD-3-Clause |
| scipy | 1.17.1 | BSD License |
| sentence-transformers | 6.3.0 | Apache-2.0 |
| shellingham | 1.5.4 | ISC License |
| six | 1.17.0 | MIT |
| sniffio | 1.3.1 | MIT OR Apache-2.0 |
| starlette | 1.10.0 | BSD-3-Clause |
| sympy | 1.14.0 | BSD |
| tabulate | 0.10.0 | MIT |
| threadpoolctl | 3.8.0 | BSD-3-Clause |
| tiktoken | 0.14.0 | MIT License |
| tokenizers | 0.23.3 | Apache Software License |
| torch | 2.14.1 | Apache-2.0 AND Apache-2.0 WITH LLVM-exception AND BSD-2-Clause AND BSD-3-Clause AND BSL-1.0 AND MIT |
| tqdm | 4.70.1 | MPL-2.0 AND MIT |
| transformers | 5.24.1 | Apache 2.0 License |
| truststore | 0.10.5 | MIT |
| typer | 0.29.3 | MIT |
| typing_extensions | 4.16.0 | PSF-2.0 |
| typing-inspection | 0.4.5 | MIT |
| typst | 0.15.2 | Apache-2.0 |
| tzdata | 2026.6 | Apache-2.0 |
| urllib3 | 2.8.0 | MIT |
| uvicorn | 0.55.0 | BSD-3-Clause |
| watchfiles | 1.3.0 | MIT |
| websockets | 17.4 | BSD-3-Clause |
| yarl | 1.25.1 | Apache-2.0 |
| zipp | 4.1.2 | MIT |

## 서버 (Java 라이브러리 94개)

| 이름 | 버전 | 라이선스 |
|---|---|---|
| angus-activation | 2.0.3 | EDL-1.0 (BSD-3-Clause) |
| antlr4-runtime | 4.13.2 | BSD-3-Clause |
| aspectjweaver | 1.9.27 | EPL-2.0 |
| byte-buddy | 1.18.17 | Apache-2.0 |
| checker-qual | 3.55.1 | MIT |
| classmate | 1.8.0 | Apache-2.0 |
| commonmark | 0.24.0 | BSD-2-Clause |
| commonmark-ext-gfm-tables | 0.24.0 | BSD-2-Clause |
| commons-logging | 1.4.0 | Apache-2.0 |
| flyway-core | 12.11.0 | Apache-2.0 |
| flyway-database-postgresql | 12.11.0 | Apache-2.0 |
| HdrHistogram | 2.2.2 | CC0-1.0 OR BSD-2-Clause |
| hibernate-core | 7.4.15.Final | Apache-2.0 |
| hibernate-models | 1.1.2 | Apache-2.0 |
| hibernate-validator | 9.1.6.Final | Apache-2.0 |
| HikariCP | 7.1.0 | Apache-2.0 |
| istack-commons-runtime | 4.1.2 | EDL-1.0 (BSD-3-Clause) |
| jackson-annotations | 2.21 | Apache-2.0 |
| jackson-core | 3.1.8 | Apache-2.0 |
| jackson-databind | 3.1.8 | Apache-2.0 |
| jakarta.activation-api | 2.1.4 | EDL-1.0 (BSD-3-Clause) |
| jakarta.annotation-api | 3.0.0 | EPL-2.0 OR GPL-2.0 WITH Classpath-exception |
| jakarta.inject-api | 2.0.1 | Apache-2.0 |
| jakarta.persistence-api | 3.2.0 | EPL-2.0 OR EDL-1.0 (BSD-3-Clause) |
| jakarta.transaction-api | 2.0.1 | EPL-2.0 OR GPL-2.0 WITH Classpath-exception |
| jakarta.validation-api | 3.1.1 | Apache-2.0 |
| jakarta.xml.bind-api | 4.0.5 | EDL-1.0 (BSD-3-Clause) |
| jaxb-core | 4.0.9 | EDL-1.0 (BSD-3-Clause) |
| jaxb-runtime | 4.0.9 | EDL-1.0 (BSD-3-Clause) |
| jboss-logging | 3.6.3.Final | Apache-2.0 |
| jspecify | 1.0.1 | Apache-2.0 |
| jul-to-slf4j | 2.0.20 | MIT |
| log4j-api | 2.26.1 | "Apache-2.0" |
| log4j-to-slf4j | 2.26.1 | "Apache-2.0" |
| logback-classic | 1.6.6 | EPL-2.0 OR LGPL-2.1 |
| logback-core | 1.6.6 | EPL-2.0 OR LGPL-2.1 |
| micrometer-commons | 1.18.0 | Apache-2.0 |
| micrometer-core | 1.18.0 | Apache-2.0 |
| micrometer-jakarta9 | 1.18.0 | Apache-2.0 |
| micrometer-observation | 1.18.0 | Apache-2.0 |
| nimbus-jose-jwt | 10.9.1 | Apache-2.0 |
| postgresql | 42.7.14 | BSD-2-Clause |
| slf4j-api | 2.0.20 | MIT |
| snakeyaml | 2.7 | Apache-2.0 |
| spring-aop | 7.1.0 | Apache-2.0 |
| spring-aspects | 7.1.0 | Apache-2.0 |
| spring-beans | 7.1.0 | Apache-2.0 |
| spring-boot | 4.2.0 | Apache-2.0 |
| spring-boot-actuator | 4.2.0 | Apache-2.0 |
| spring-boot-actuator-autoconfigure | 4.2.0 | Apache-2.0 |
| spring-boot-autoconfigure | 4.2.0 | Apache-2.0 |
| spring-boot-data-commons | 4.2.0 | Apache-2.0 |
| spring-boot-data-jpa | 4.2.0 | Apache-2.0 |
| spring-boot-flyway | 4.2.0 | Apache-2.0 |
| spring-boot-health | 4.2.0 | Apache-2.0 |
| spring-boot-hibernate | 4.2.0 | Apache-2.0 |
| spring-boot-http-converter | 4.2.0 | Apache-2.0 |
| spring-boot-jackson | 4.2.0 | Apache-2.0 |
| spring-boot-jarmode-tools | 4.2.0 | Apache-2.0 |
| spring-boot-jdbc | 4.2.0 | Apache-2.0 |
| spring-boot-jpa | 4.2.0 | Apache-2.0 |
| spring-boot-micrometer-metrics | 4.2.0 | Apache-2.0 |
| spring-boot-micrometer-observation | 4.2.0 | Apache-2.0 |
| spring-boot-persistence | 4.2.0 | Apache-2.0 |
| spring-boot-security | 4.2.0 | Apache-2.0 |
| spring-boot-security-oauth2-resource-server | 4.2.0 | Apache-2.0 |
| spring-boot-servlet | 4.2.0 | Apache-2.0 |
| spring-boot-sql | 4.2.0 | Apache-2.0 |
| spring-boot-tomcat | 4.2.0 | Apache-2.0 |
| spring-boot-transaction | 4.2.0 | Apache-2.0 |
| spring-boot-validation | 4.2.0 | Apache-2.0 |
| spring-boot-web-server | 4.2.0 | Apache-2.0 |
| spring-boot-webmvc | 4.2.0 | Apache-2.0 |
| spring-context | 7.1.0 | Apache-2.0 |
| spring-core | 7.1.0 | Apache-2.0 |
| spring-data-commons | 4.2.0 | Apache-2.0 |
| spring-data-jpa | 4.2.0 | Apache-2.0 |
| spring-expression | 7.1.0 | Apache-2.0 |
| spring-jdbc | 7.1.0 | Apache-2.0 |
| spring-orm | 7.1.0 | Apache-2.0 |
| spring-security-config | 7.2.0 | Apache-2.0 |
| spring-security-core | 7.2.0 | Apache-2.0 |
| spring-security-crypto | 7.2.0 | Apache-2.0 |
| spring-security-oauth2-core | 7.2.0 | Apache-2.0 |
| spring-security-oauth2-jose | 7.2.0 | Apache-2.0 |
| spring-security-oauth2-resource-server | 7.2.0 | Apache-2.0 |
| spring-security-web | 7.2.0 | Apache-2.0 |
| spring-tx | 7.1.0 | Apache-2.0 |
| spring-web | 7.1.0 | Apache-2.0 |
| spring-webmvc | 7.1.0 | Apache-2.0 |
| tomcat-embed-core | 11.0.27 | Apache-2.0 |
| tomcat-embed-el | 11.0.27 | Apache-2.0 |
| tomcat-embed-websocket | 11.0.27 | Apache-2.0 |
| txw2 | 4.0.9 | BSD-3-Clause (EDL-1.0) |
