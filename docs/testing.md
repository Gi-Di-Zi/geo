# 시험과 검증

[README로 돌아가기](../README.md)

## 자동 CI (자체 서버)

GitHub Actions 대신 자체 서버에서 [`deploy/selfhost-ci.json`](../deploy/selfhost-ci.json)의 단계를 모두 필수로 실행합니다. 실패 무시나 선택적 성공 처리는 없습니다.

1. `npm ci`
2. `npm run lint` — 변경 범위의 lint 규칙
3. `npm run test:lint` — lint 규칙 자체의 정상·위반 입력 시험
4. `npm run test:reference-updates` — 기준자료 갱신의 동시 요청·중단 복구
5. 주소·코드 단위 시험 10개 파일 (`tests/link/*.test.ts`, 외부 사전 없이 실행)
6. `npm run test:recommend` — 실제 카탈로그로 추천·제공 방식 검증
7. `python3 tests/viz/upload-runner.test.py` — 가짜 변환기로 업로드 작업자의 동시 실행·중단 복구·소유권 검증
8. `npm run build`

같은 묶음을 로컬에서는 `npm test`로 실행합니다(빌드 제외).

## 실행 환경이 필요한 시험

| 명령 | 필요한 환경과 확인 범위 |
|---|---|
| `npm run test:viz` | 실행 중인 dev/preview 서버와 Chrome(`VIZ_BROWSER_PATH`). 탐색·모바일 표시·MCP 리소스 |
| `npm run test:mcp-app` | 서버·브라우저·변환 작업자와 변환 도구. 공식 MCP Apps AppBridge로 조건 전달 → 업로드 → 추천 변경 → 변환 → 결과 지도 → 내려받기 |
| `npm run test:snippets` | 예시 결과를 제공하는 사이트(`VIZ_TEST_URL`)와 Chrome. 적용 코드를 그대로 번들·실행해 뷰어×결과 종류마다 그려지는지, 독립 HTML 지도가 열리는지 |
| `npm run test:qgis` | 설치된 QGIS와 변환 작업자가 있는 서버(`QGIS_TEST_URL`). 플러그인 흐름 시험과 패널을 조작하는 데스크톱 시험 |
| `npm run test:link` | 개발 서버·브라우저·공식 사전과 HTTP/MCP 연결 |
| `npm run check` | 수집·변환한 실제 샘플과 서비스 전체(26개 형식) |

일반 CI 통과와 위 시험의 실행 결과는 구분해 기록합니다.
