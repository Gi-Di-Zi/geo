# AGENTS.md

공간 데이터 변환·시각화 웹(Nuxt)과 격리된 변환 작업자로 이루어진 저장소입니다. 화면, 업로드 판별, MCP 도구가 모두 `shared/catalog`를 읽습니다. 확장자나 레시피를 바꾸면 화면과 도구가 함께 바뀝니다.

## 시험

변경을 마치면 아래를 로컬에서 통과시킨 뒤 반영합니다. 등록된 CI는 설치·lint·타입 검사·빌드만 하고 시험은 돌리지 않습니다.

```bash
npm ci
npm test           # lint + 오프라인 단위 시험
npm run typecheck
npm run build
```

## 규칙

- 공개 저장소입니다. 서버 주소, 키, 내부 운영 절차, `.env`, 예시 데이터와 변환 결과를 커밋하지 않습니다.
- 원격 브랜치는 `main`(운영), `dev`, `test`만 둡니다. 작업은 로컬 브랜치에서 하고 `dev`에만 반영합니다. `main`은 소유자가 승인한 승격으로만 바뀝니다.
- 커밋 작성자는 GitHub noreply 주소를 씁니다.
- 배포 방법은 [`deploy/README.md`](deploy/README.md)를 봅니다. 운영 반영은 소유자 승인이 필요합니다.
