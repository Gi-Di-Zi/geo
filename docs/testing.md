# 시험과 검증

[README로 돌아가기](../README.md)

## 로컬 시험과 자동 CI

Node.js 24.19.0에서 다음 순서로 확인합니다.

```sh
npm ci
npm test
npm run typecheck
npm run build
```

`npm test`는 lint에 이어 검사기 동작, 기준자료 갱신, 주소·코드 변환, 추천과 결과 제공, 페이지 정보, 방문 통계, 노트 원문을 검사합니다. 마지막에는 가짜 변환기를 사용해 업로드 작업자의 동시 실행과 중단 복구를 확인합니다. 정확한 대상은 [package.json](../package.json)에 있습니다.

자체 서버의 [CI 설정](../deploy/selfhost-ci.json)은 설치, lint, 타입 검사, 빌드를 실행합니다. 단위 시험과 브라우저 시험은 로컬에서 별도로 진행합니다.

## 실행 환경이 필요한 시험

| 명령 | 필요한 환경과 확인 범위 |
|---|---|
| `npm run test:viz` | 실행 중인 서버(`VIZ_TEST_URL`)와 Chrome(`VIZ_BROWSER_PATH`). 홈과 예시 탐색, 모바일 표시, 노트 바로가기, 파일 보관 안내, 복사 실패 안내, MCP 리소스 |
| `npm run test:mcp-app` | 서버·브라우저·변환 작업자와 변환 도구. 공식 MCP Apps AppBridge로 조건 전달 → 업로드 → 추천 변경 → 변환 → 결과 지도 → 내려받기 |
| `npm run test:snippets` | 예시 결과를 제공하는 사이트(`VIZ_TEST_URL`)와 Chrome. 적용 코드를 그대로 번들·실행해 뷰어×결과 종류마다 그려지는지, 독립 HTML 지도가 열리는지 |
| `npm run test:qgis` | 설치된 QGIS와 변환 작업자가 있는 서버(`QGIS_TEST_URL`). 플러그인 흐름 시험과 패널을 조작하는 데스크톱 시험 |
| `npm run test:link` | 개발 서버·브라우저·공식 사전과 HTTP/MCP 연결 |
| `npm run check` | 수집·변환한 실제 샘플과 서비스 전체(26개 형식) |

일반 CI 통과와 위 시험의 실행 결과는 구분해 기록합니다.
