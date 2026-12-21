# 배포 설정

## 자체 서버 배포

등록된 작업공간에서 저장소의 로컬 시험을 통과한 뒤 `"$WORKSPACE/ops/bin/release" geo web dev --sha "$(git rev-parse HEAD)"`를 실행합니다. WORKSPACE는 서버 작업공간 루트입니다. dev 감시 원장에서 CI·DEV·운영 준비 결과를 확인합니다. `web prod`는 승인 대기를 표시합니다. 소유자 승인 후 dev → main 승격 결과는 같은 명령에 `--status`를 붙여 확인합니다. Geo는 웹만 지원합니다. 데이터베이스와 변환 작업자 자료를 별도로 보존합니다.

공개 사이트(https://geospatial.kro.kr)를 띄우는 설정 파일입니다. 운영 절차·서버 주소·키 관리 같은 내부 내용은 저장소 밖에서 관리합니다.

| 파일 | 역할 |
|---|---|
| `Dockerfile` | `npm ci` → `npm run build`로 만든 `.output`만 담는 웹 실행 이미지 |
| `Dockerfile.web` | 비루트 프록시 이미지. 배포 전 검증한 이미지를 대상 엔진에 적재하고 Compose 태그의 SHA-256과 실제 이미지 ID가 일치하는지 확인한다. 복구를 위해 동일한 이미지 아카이브를 보관한다. |
| `public.nginx.conf` | 공개 앞단. 정적 결과(`/data`)·예시 공간 서비스(`/svc`)·MCP·업로드 경로를 나누고 요청 한도를 건다 |
| `worker.proxy.conf` | 업로드 변환 작업자로 넘기는 경로 설정 |
| `geo-conversion-worker.service` | 업로드 변환 작업자(systemd 사용자 서비스). 변환 도구는 별도 rootless Docker 엔진에서 메모리·CPU·시간을 제한해 실행 |
| `compose.coolify.json` | 웹 컨테이너 구성 |
| `selfhost-ci.json` | 자체 서버 CI의 필수 단계 (설치 → lint → 타입 검사 → 빌드) |

## 공개 배포에서 지키는 것

- 웹 컨테이너에는 Docker 소켓을 붙이지 않습니다. 변환은 전용 작업자가 격리된 컨테이너에서 실행합니다.
- 공개 업로드는 결과 파일을 만드는 방식만 허용합니다. 입력 20MiB, 접속자별 하루 1GiB, 서버 전체 동시 변환 1개.
- URL 가져오기, 서버 파일 경로 읽기, 새 공간 서비스 발행, Cesium for Unreal 실행은 공개 배포에서 제공하지 않습니다.
- 원본·결과와 공간 DB는 일관된 스냅숏으로 따로 백업합니다.
