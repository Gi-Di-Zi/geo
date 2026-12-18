# geo-web-bridge

**내 데이터로 지도 만들기와 지점 비교.** 엑셀·CSV의 위치를 검사하고, 선택한 지점과의 거리와 시군구별 분포를 비교합니다. 공개 원본이 웹 지도·3D로 바뀌는 과정을 따라가거나 주소와 코드를 변환할 수도 있습니다.

**사이트:** [geospatial.kro.kr](https://geospatial.kro.kr) — 공개만 해 둔 개인 프로젝트로, 계속 다듬고 있습니다.

![수집 → 전처리 → 웹 형태 변환 → 시각화로 이어지는 데이터 유형별 처리 흐름도](docs/images/flow.jpg)

## 주요 기능

| 기능 | 내용 |
|---|---|
| [내 데이터로 지도 만들기](https://geospatial.kro.kr/workbench) | 기기에서 표 열기, 좌표 품질 검사, 반경·최근접·시군구 집계, CSV와 GeoJSON 저장. [오프라인 도구](https://geospatial.kro.kr/geo-workbench.html)는 브라우저에서 열어 계속 사용 |
| [공간 데이터 시각화](https://geospatial.kro.kr/viz) | 8개 데이터 유형, 26개 확장자의 실제 공개 원본과 72개 처리 경로. 경로마다 실행한 명령·로그·시간·결과 크기를 남기고, 결과를 웹 뷰어 4종에서 나란히 비교 |
| [내 파일로 변환](https://geospatial.kro.kr/viz/upload) | 형식 자동 판별 → 대상 라이브러리·목적별 변환 추천 → 격리된 변환 → 결과 지도, 결과 파일 + 적용 코드 또는 바로 열리는 HTML 지도. 공개 사이트는 파일 방식만 제공하며, 원본과 결과는 임시 보관 후 삭제합니다. |
| [국내 주소·코드 변환](https://geospatial.kro.kr/link) | PNU·법정동·행정동코드·지번·도로명주소·좌표를 서로 변환. 필지 경계·건물 유무·토지 속성까지 |
| [생활 지도](https://geospatial.kro.kr/map) | 길찾기, 이동 시간에 맞는 도착지 추천, 모임 장소, 산책 코스와 지역별 통계를 비교하는 분석 지도 |
| [개념 정리노트](https://geospatial.kro.kr/notes) | 좌표계·벡터·래스터·3D·BIM 개념을 질문 단위로 정리. 항목마다 출처 |
| 외부 도구 연결 (베타) | [AI 대화(MCP Apps)](https://geospatial.kro.kr/ai)와 [QGIS 플러그인](https://geospatial.kro.kr/qgis)에서 같은 변환·주소 기능을 쓰는 방법. 이렇게 활용할 수 있다는 것을 보여 주는 단계 |

| CityGML → 3D Tiles (도쿄역) | 변환 단계: 방식·도구 고르기와 실행 기록 |
|---|---|
| ![MapLibre + Deck.gl로 본 도쿄역 일대 CityGML 건물 3D Tiles](docs/images/view-citygml.jpg) | ![CSV를 GDAL·GeoPandas·GeoServer·martin으로 바꾸는 방식 비교와 실행 요약](docs/images/convert.jpg) |

## 내 지도 작업 순서

1. 첫 줄에 열 이름이 있는 CSV·TSV·XLSX(파일 1MiB, 2,000행, 50열 이내)를 열거나 표를 붙여넣습니다. 엑셀 수식은 값으로 바꾸고 긴 번호는 텍스트로 저장합니다. 엑셀은 셀 서식 대신 저장된 값을 읽습니다.
2. 경도·위도 또는 원본 좌표계와 X·Y 열을 고릅니다. 주소나 PNU는 웹에서 조회할 열을 선택해 서로 다른 값 20개까지 요청합니다. 민감한 정보는 제외하세요. 선택한 값은 서버가 조회하며 주소 확인에 VWorld를 이용합니다. 도로 배경을 켜면 OSM에 해당 화면의 타일을 요청합니다.
3. 표에서 누락과 중복을 확인하고 기준점을 선택합니다. 직선거리 반경은 기준점과 같은 좌표에 있는 행을 각각 포함합니다. 시군구 집계는 [2024년 말 단순화 경계](scripts/reference/korea.md)를 참고합니다. 경계에 걸치거나 국내 경계에 속하지 않는 위치는 별도로 셉니다.
4. 원본 열을 포함한 결과 CSV 또는 선택한 속성의 GeoJSON을 저장합니다. 웹에서는 처음 연 시각부터 같은 탭에서 최대 24시간 복원합니다. 오프라인 도구는 데이터를 포함하지 않는 HTML 한 파일입니다. 브라우저로 열고 결과 CSV의 Geo_경도와 Geo_위도를 사용하세요. 도구 자체는 파일을 자동 저장하지 않습니다. 웹에서 ‘전체 표가 든 내 지도 저장’을 별도로 누르면 원본 표 전체와 수정한 좌표, 분석 설정이 들어간 개인용 HTML을 만듭니다. 이 파일은 직접 보관하며 웹 미리보기의 기한이 적용되지 않습니다.

## 생활 지도

상단의 **지도 만들기**, **주소·코드 변환**, **공간 파일 변환**으로 내 자료를 확인합니다. **데이터 활용 예시 → 생활 지도**(`/map`)에서는 경로와 장소를 찾거나 지역 통계를 비교합니다. 탭을 바꾸면 진행 중인 경로 탐색을 중단하고 선택한 지점과 이미 찾은 경로는 유지합니다.

| 질문 | 탭 | 비교할 수 있는 것 |
|---|---|---|
| 어디로 가야 할까? | 길찾기 | 서울 버스와 수도권 전철, 도보·자동차·자전거 경로 |
| 정해진 시간 안에 어디까지 갈 수 있을까? | 도착지 정하기 | 서울의 역·정류장 후보와 주거·일자리·상권 지표 |
| 여러 사람이 모이기 좋은 곳은 어디일까? | 모임 장소 정하기 | 출발지별 소요 시간과 경로, 공통 도착지 후보 |
| 얼마나 걸으면 돌아올 수 있을까? | 산책 코스 정하기 | 시간 또는 반환점을 기준으로 출발지에 돌아오는 도보 코스 최대 세 개 |
| 지역별 분포는 어떻게 다를까? | [분석 지도](https://geospatial.kro.kr/map?tab=analysis) | 주거 만족도, 월세 구간별 비율, 사업체 수, 외지인 방문 추정치 |

분석 지도는 미리 준비한 전국 지표를 보여 줍니다. 도착지·모임 장소의 지역 비교와 산책로의 노면·경사 표시는 직접 켤 때만 불러옵니다. 전국 통계로 지역을 비교할 수 있으며, 서울 버스와 수도권 전철을 이용하는 추천은 해당 교통망 범위에서 제공합니다. 실시간 도착 정보는 예상 소요 시간에 반영되지 않습니다.

[생활 지도 이용 방법과 데이터 출처](docs/map.md)에서 계산 기준, 통계의 지역·시점, 검색과 길찾기 과정에서 외부 서비스로 전송하는 항목을 확인할 수 있습니다.

## 기술 스택

| 영역 | 사용 |
|---|---|
| 웹 | Nuxt 4, Vue 3, TypeScript |
| 지도·3D | OpenLayers, MapLibre GL JS, Deck.gl, CesiumJS, PMTiles |
| 변환 도구 | GDAL, PDAL, tippecanoe, py3dtiles, mago 3DTiler, IfcConvert 등 (버전을 고정한 Docker 이미지) |
| 공간 서버 | PostGIS, GeoServer(WMS·WMTS·WFS·OGC API Features), martin |
| 외부 연결 | MCP(Streamable HTTP) + MCP Apps, QGIS 플러그인(Python) |
| 주소·코드 | 행정안전부 법정동·행정동 코드, VWorld 검색·지오코더·연속지적도·토지특성 |
| 운영 | 자체 서버, rootless Docker 변환 작업자, nginx, 자체 CI |

## 구조

```mermaid
flowchart LR
  spec["확장자 카탈로그<br/>출처·명령·결과물·뷰어 지원"] --> recipe["고정된 변환 레시피"]
  upload["웹 업로드 / MCP Apps / QGIS"] --> job["형식 판별·추천·작업 상태"]
  job --> worker["격리된 변환 작업자<br/>rootless Docker"]
  recipe --> worker
  worker --> out["결과 파일·실행 기록"]
  out --> web["OpenLayers · MapLibre<br/>Deck.gl · CesiumJS"]
  spec --> web
```

화면(흐름도·현황·뷰어 메뉴), 업로드 판별, MCP 도구가 모두 같은 카탈로그([`shared/catalog`](shared/catalog))를 읽습니다. 확장자나 레시피를 추가하면 화면과 도구가 함께 바뀝니다.

## 기술적으로 고민한 것

- **규칙 기반 변환 추천.** 대상 라이브러리, 목적(빠른 미리보기·대용량·원본 보존), 파일 특성(크기·피처 수·좌표계)으로 방식을 고릅니다. 별도 LLM을 부르지 않는 명시 규칙([`shared/recommend.ts`](shared/recommend.ts))이며, 지원하지 않는 조합은 이유와 대안을 보여 줍니다. 변환을 시작할 때 서버가 다시 검증합니다.
- **공개 업로드를 안전하게.** 웹 컨테이너에는 Docker 소켓을 붙이지 않고, 별도 작업자가 rootless Docker에서 도구를 실행합니다. 입력 크기·ZIP 해제·동시 변환 수를 제한하고, 재시작 중 같은 변환이 두 번 돌지 않게 커널 잠금을 씁니다([시험](tests/viz/upload-runner.test.py)). 공개 배포는 결과를 내려받은 뒤 원본·결과를 지워 서버 저장 공간이 쌓이지 않게 합니다([정리 규칙](server/utils/ephemeral.ts)).
- **좌표와 위치.** 국내 TM 좌표의 재투영, CityGML 위경도 축 순서, IFC의 `IfcMapConversion`·`IfcSite`로 모델을 원위치에 놓는 처리를 레시피별로 다룹니다.
- **가져가서 쓸 수 있는 결과.** 결과 zip 안에 이 서버 주소 의존이 없는지, `tileset.json`·`layer.json`이 가리키는 파일이 있는지 검사합니다. 호스팅 조건(MIME·Range·CORS)과 라이브러리별 적용 코드를 함께 주고, 적용 코드를 실제로 번들해 그려지는지 시험합니다.
- **같은 규칙을 웹·AI·QGIS에서.** MCP Apps로 대화 안에 업로드·추천·결과 화면을 띄우고, QGIS 플러그인은 같은 서버 API를 씁니다.

## 실행

배포 환경과 같은 Node.js 24.19.0을 권장합니다. 설치할 때 Node.js로 TypeScript 스크립트를 직접 실행합니다.

```bash
npm ci
npm run dev        # http://localhost:3000
npm test           # lint + 단위 시험과 기준자료 갱신 확인
```

예시 데이터와 변환 결과는 저장소에 넣지 않습니다. 로컬에서 예시를 만들려면 Docker가 필요하며 `npm run setup`(점검 → 공간 서버 → 원본 수집·변환 → 검사)을 씁니다. 위치·경계 조회에는 `.env`의 VWorld 키가 필요합니다([`.env.example`](.env.example)).

## 공개 사이트의 범위와 한도

- **파일 보관** — 웹, MCP 앱, QGIS에서 올린 변환 원본과 결과는 첫 다운로드 완료 10분 후와 변환 완료 30분 후 중 이른 시점부터 삭제 대상입니다. 결과는 바로 내려받으세요.
- 업로드한 데이터는 파일로만 제공합니다. 새 공간 서비스(WMS 등)는 발행할 수 없습니다.
- 원본을 출처에서 새로 받아 처리하는 작업(수집·변환 재실행), URL 가져오기, 서버 파일 경로 읽기는 지원하지 않습니다.
- Cesium for Unreal 엔진 화면은 비활성화되어 있습니다.
- 업로드 한도 — 파일 20MiB, ZIP 해제 후 200MiB, 접속자별 하루 1GiB, 서버 전체 동시 변환 1개

## 문서

- [기능 아이디어와 개발 순서](docs/feature-ideas.md) — 후속 기능 10가지, 첫 구현 범위와 검증 예시를 정리한 검토안
- [기능 상세](docs/features.md) — 다른 도구와의 차이, 형식별 지원 범위, MCP Apps 연결, 주소·코드 변환, QGIS 플러그인
- [구현 상세](docs/visualization.md) — 파이프라인, 카탈로그 구조, 로컬 개발
- [시험과 검증](docs/testing.md) · [배포 설정](deploy/README.md) · [주소·코드 기준자료](docs/link/data-sources.md)

## 라이선스

| 대상 | 조건 |
|---|---|
| 이 저장소의 코드·문서 | [MIT License](LICENSE), Copyright © 2026 Gi-Di-Zi |
| 샘플 원본·변환 결과 | 각 원본 데이터의 라이선스. 출처는 [형식별 수집 정의](shared/catalog)와 [출처 목록](shared/catalog/sources.ts) |
| 업로드한 자료 | 자료의 원래 이용 조건 |
| 배경지도·외부 서비스 | OpenStreetMap, VWorld 등 각 제공자의 조건 |
| 외부 라이브러리·Docker 도구 | 각 배포본의 라이선스 ([도구 카탈로그](shared/catalog/tools.ts)) |
