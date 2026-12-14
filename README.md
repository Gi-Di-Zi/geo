# geo-web-bridge

**공간 데이터를 웹 지도·3D로.** 실제 공개 원본을 수집·전처리하고 웹 형식으로 바꿔, 같은 데이터를 OpenLayers·MapLibre·Deck.gl·CesiumJS에서 비교하는 프로젝트입니다. 내 파일을 올리면 같은 규칙으로 변환해 바로 쓸 결과 파일과 적용 코드를 줍니다.

**사이트:** [geospatial.kro.kr](https://geospatial.kro.kr) — 공개만 해 둔 개인 프로젝트로, 계속 다듬고 있습니다.

![수집 → 전처리 → 웹 형태 변환 → 시각화로 이어지는 데이터 유형별 처리 흐름도](docs/images/flow.jpg)

## 주요 기능

| 기능 | 내용 |
|---|---|
| [공간 데이터 시각화](https://geospatial.kro.kr/viz) | 8개 데이터 유형, 26개 확장자의 실제 공개 원본과 72개 처리 경로. 경로마다 실행한 명령·로그·시간·결과 크기를 남기고, 결과를 웹 뷰어 4종에서 나란히 비교 |
| [내 파일로 변환](https://geospatial.kro.kr/viz/upload) | 형식 자동 판별 → 대상 라이브러리·목적별 변환 추천 → 격리된 변환 → 결과 지도, 결과 파일 + 적용 코드 또는 바로 열리는 HTML 지도. 공개 사이트는 파일 방식만 제공하며, 원본과 결과는 임시 보관 후 삭제합니다. |
| [국내 주소·코드 변환](https://geospatial.kro.kr/link) | PNU·법정동·행정동코드·지번·도로명주소·좌표를 서로 변환. 필지 경계·건물 유무·토지 속성까지 |
| [지도 실험실](https://geospatial.kro.kr/map) | 길찾기, 이동 시간에 맞는 도착지 추천, 여러 출발지에서 모이기 좋은 곳과 각자의 경로 비교 |
| [개념 정리노트](https://geospatial.kro.kr/notes) | 좌표계·벡터·래스터·3D·BIM 개념을 질문 단위로 정리. 항목마다 출처 |
| 외부 도구 연결 (베타) | [AI 대화(MCP Apps)](https://geospatial.kro.kr/ai)와 [QGIS 플러그인](https://geospatial.kro.kr/qgis)에서 같은 변환·주소 기능을 쓰는 방법. 이렇게 활용할 수 있다는 것을 보여 주는 단계 |

| CityGML → 3D Tiles (도쿄역) | 변환 단계: 방식·도구 고르기와 실행 기록 |
|---|---|
| ![MapLibre + Deck.gl로 본 도쿄역 일대 CityGML 건물 3D Tiles](docs/images/view-citygml.jpg) | ![CSV를 GDAL·GeoPandas·GeoServer·martin으로 바꾸는 방식 비교와 실행 요약](docs/images/convert.jpg) |

## 지도 실험실

지도 위에서 **길찾기**, **도착지 정하기**, **모임 장소 정하기**를 전환할 수 있습니다. 각 탭의 입력과 선택은 페이지를 열어 둔 동안 유지됩니다.

- **도착지 정하기**에서 출발지, 이동 시간, 교통수단, 환승 여부를 고르면 [서울 행정동 경계](https://data.seoul.go.kr/dataList/OA-22160/S/1/datasetView.do) 안의 역·정류장을 최대 다섯 곳까지 보여줍니다. 같은 동에서는 가장 빨리 갈 수 있는 곳을 남깁니다.
  - **집 구하기**는 [서울특별시 2025 서울서베이](https://data.seoul.go.kr/dataList/OA-15564/F/1/datasetView.do) 가구주 통계표 1의 구별 주거환경 만족도(10점 만점)를 먼저 비교합니다. 점수가 같으면 월세 중앙값이 낮은 곳, 계약 표본이 많은 곳 순입니다. 구별 한 곳씩 고르고 남는 자리에 다른 동을 채웁니다. 월세 상한은 동네의 중앙값에 적용합니다.
  - 월세 자료는 [서울시 부동산 전월세가 정보](https://data.seoul.go.kr/dataList/OA-21276/S/1/datasetView.do)의 2026년 9~11월 단독다가구·연립다세대·오피스텔 신규 월세 계약입니다. [행정안전부 2026-11-11 관할 관계](https://www.mois.go.kr/frt/bbs/type001/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000052&nttId=131063)로 연결한 법정동 전체를 합산하며 유효 계약이 10건 미만이면 제외합니다. 같은 법정동 묶음에서는 한 곳만 추천합니다. 보증금과 월세의 중앙값은 각각 계산합니다. 매물 링크는 해당 법정동(여러 곳이면 구)의 당근부동산 월세 목록을 엽니다. 매물 유형·호가·수량은 계약 통계와 다를 수 있습니다.
  - [월세 통계표](scripts/reference/seoul-monthly-rent-2026-09-11.csv)의 기준일은 2026-12-14입니다. 원본 CSV의 SHA-256은 `0b8487409aef4b7e9644391da757f171d37a2235dfe2ca5038ced700e3c2e361`입니다. `python3 scripts/rent-statistics.py 전월세가.csv 행정동snapshot.json`으로 검산할 수 있습니다. 행정동 파일은 주소·코드 연계의 행정동 기준자료를 사용합니다. 추가 신고와 정정으로 이후 집계는 달라질 수 있습니다.
  - **직장 찾기**는 [서울시 2026년 2분기 직장인구](https://data.seoul.go.kr/dataList/OA-22184/S/1/datasetView.do)와 [서울특별시 기본통계 2024년 종사자 규모별 사업체 수](https://stat.eseoul.go.kr/statHtml/statHtml.do?conn_path=I2&orgId=201&tblId=DT_201004_O040003_2015)를 비교합니다. 두 통계가 있는 동별로 직장인구와 종사자 10인 이상 사업체 수의 순위를 합산하고, 동점이면 직장인구가 많은 동을 우선합니다. 현재 채용 여부는 알 수 없습니다.
    - 사업체 자료는 [국가통계포털](https://kosis.kr/statHtml/statHtml.do?orgId=201&tblId=DT_201004_O040003_2015)의 전체 사업체 수에서 1~4명과 5~9명 사업체 수를 뺀 값입니다. 지도 경계에 맞춰 상일1·2동을 상일동으로 합치고 개포3동을 옛 명칭인 일원2동에 연결했습니다.
  - **만남의 장소 찾기**는 서울시 상권분석서비스의 2026년 2분기 [외식업 점포 수](https://data.seoul.go.kr/dataList/OA-22172/S/1/datasetView.do), [주말 추정매출 건수](https://data.seoul.go.kr/dataList/OA-22175/S/1/datasetView.do), 1분기 대비 주말 건수 증감률을 비교합니다. 세 지표가 모두 있는 서울 행정동 안에서 각 지표를 내림차순으로 매겨 순위의 합이 작은 순으로 추천합니다. 동점이면 가장 긴 이동 시간, 전체 이동 시간 순으로 비교합니다. 실시간 방문자 수나 개별 업소 평점은 반영하지 않습니다.
  - **혼잡 피하기**는 출발지에서 후보지 방향으로 출근(07~09시) 또는 퇴근(18~20시) 시간대의 통계가 있는 경로만 탐색합니다. [서울교통공사 2026년 3분기 1~8호선 통계](https://data.seoul.go.kr/dataList/OA-12928/F/1/datasetView.do)에서 평일 30분 단위 혼잡도 4개의 평균이 정원의 100% 이상인 구간은 지나지 않습니다. 버스는 [서울시 2026년 11월 시간대별 승하차](https://data.seoul.go.kr/dataList/OA-12913/S/1/datasetView.do) 중 월간 승차 합계가 연결된 정류장의 상위 20%에 드는 곳에서 탑승하지 않습니다. 환승하면 지하철과 버스 각각 가장 높은 값을 표시합니다. 실시간 지연은 소요 시간에 더하지 않습니다.
- **모임 장소 정하기**에서는 출발지를 추가하고 도착지를 비우면 각자의 제한 시간 안에 모두가 도착할 수 있는 곳을 추천합니다. 기본값은 위와 같은 인기 상권 기준입니다. 가장 오래 걸리는 사람의 시간을 먼저 줄이거나 전체 이동 시간의 합을 먼저 줄일 수 있습니다. 도착지를 지정하면 시간 제한 없이 각 출발지에서 그곳까지 가는 경로를 찾습니다. 사람을 선택하면 지도에서 해당 경로가 강조되고 상세 안내가 바뀝니다.
- 넓은 화면에서는 후보 옆에 상세 경로가 열립니다. 좁은 화면에서는 후보를 누르면 목록이 상세로 전환됩니다. **추천 근거**를 누르면 선택한 동네의 지표와 출처를 확인할 수 있습니다. 닫기 또는 Esc로 후보에 돌아갑니다.
- 추천에는 서울 버스와 수도권 전철 노선의 예상 시간을 씁니다. 서로 300m 이내인 후보는 하나만 보여줍니다. 모임에서는 인접 정류장에서 마지막 300m까지 걷는 경우도 비교하며, 전체 수단을 선택하면 850m 안에서 바로 걷는 경우도 포함합니다.

지도를 끌면 화면이 이동합니다. 빈 곳을 눌러도 지점이 지정되지 않습니다. 표시된 장소·역·정류장을 누르면 위치와 정보를 확인하고 ‘출발지로’ 또는 ‘도착지로’를 고를 수 있습니다. 길찾기는 대중교통으로 시작합니다. 출발과 도착 입력칸에서 각각 내 위치를 선택할 수 있습니다. 전체·버스·지하철·버스 + 지하철 중에서 선택합니다. 마지막 항목은 두 수단을 모두 타는 경로입니다. 최적 경로는 예상 소요 시간, 최소 환승은 갈아타는 횟수, 최소 도보는 환승을 포함한 총 보행 거리를 기준으로 고릅니다. 한 경로가 여러 기준에 해당하면 함께 표시하고 다른 노선의 대안을 포함해 최대 세 개를 안내합니다. 경로를 선택하면 지도와 상세 안내가 함께 바뀝니다. 구간을 누르면 지도에서 해당 구간이 확대됩니다.

- 지도에서 지하철은 [서울교통공사 노선도](https://www.seoulmetro.co.kr/kr/cyberStation.do)의 노선색을 쓴 실선과 동그라미로, 버스는 긴 파선과 네모로, 환승 도보는 점선으로 표시합니다. 축소하면 가까운 중간 정류장 기호가 일부 생략됩니다.
- 대중교통 경로는 브라우저에서 계산합니다. 연결선은 정류장 순서를 나타냅니다. 출발과 도착 반경 850m, 환승 반경 300m, 최대 세 번의 환승을 허용합니다. 총 소요 시간은 정류장 사이의 거리와 구간 시간으로 추정합니다. 실제 도보 연결과 첫차·막차, 현재 도착 정보는 계산에 반영하지 않습니다. 경로 옵션에서 환승 없이 가는 경로로 제한할 수 있습니다. 버스와 지하철을 함께 타는 조건은 환승이 필요합니다.
- [서울대중교통](https://bus.go.kr/app/)에서 서울 버스의 다음 도착 정보와 지하철 1~9호선 일반 열차의 위치를 조회합니다. 지도에서 역·정류장을 선택하거나 대중교통 경로의 승차 구간을 펼쳐 확인합니다. 지하철은 방면과 역 순서, 열차의 최근 관측 시각과 구간별 이동 시간으로 다음 열차가 몇 분 뒤에 도착할지 추정합니다. 탑승 전 종착역과 정차 여부를 확인하세요.
- 실시간 표시 중에는 브라우저에서 정류소 ID나 호선만 서울대중교통으로 보내 약 30초마다 조회합니다. 탭을 숨기면 중지하며 같은 조회는 기기에서 25초간 공유합니다. 공개 웹 안내의 응답 형식이 바뀌거나 정보가 비면 실시간 안내가 제한됩니다. 이 경우에도 기기 내 경로 탐색은 계속됩니다.
- 역명과 정류장명은 한글을 우선합니다. 로마자 역명은 한글 음절을 옮긴 보조 색인으로 검색하며, 행정구역과 도로명은 현지어 표기를 사용합니다.
- [노선 자료 준비](scripts/transit-data.ts)는 dev·build·generate 전 [서울시 버스 노선별 정류소](https://data.seoul.go.kr/dataList/OA-1095/A/1/datasetView.do), [서울교통공사 역간거리 및 소요시간](https://data.seoul.go.kr/dataList/OA-12034/S/1/datasetView.do), [OpenStreetMap 기반 전철 정류장과 운행 순서](https://github.com/helloGoni/korea-isochrone-map/tree/5ba15ea15b611ea3fc6c13e42cb75256fc812171)를 내려받아 SHA-256을 확인합니다. 첫 실행에는 네트워크가 필요하며 확인한 원본은 `.data/transit`에 재사용합니다. 전철 자료의 리비전을 변경할 때는 선택한 노선의 정류장 순서, 지선과 순환 방향을 다시 확인합니다.
- 배경지도와 전철 자료는 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)입니다. [가공한 노선 자료(ODbL)](https://geospatial.kro.kr/seoul-transit-v5.json)를 내려받을 수 있습니다. 역·정류장 검색은 로컬에서 처리합니다. 도로명과 건물번호 또는 법정동과 지번을 입력하고 돋보기나 Enter를 누르면 [Postcodify](https://www.poesis.dev/postcodify/)에서 두 주소를 함께 찾습니다. 상세주소는 입력하지 마세요. 건물 위치가 확인되지 않으면 건물명으로 검색하거나 지도에 표시된 장소를 선택하세요.
- 주소를 선택하면 연결된 도로명주소를, 장소를 검색하면 검색어를 [Photon 검색 API](https://github.com/komoot/photon/blob/master/docs/api-v1.md)에 보냅니다. 기본 도보·자동차·자전거 경로를 요청하면 [FOSSGIS](https://routing.openstreetmap.de/about.html)의 [OSRM Route API](https://project-osrm.org/docs/v26.6.1/http)로 두 좌표를 보냅니다. 공개 서비스의 이용 한도에 맞춰 경로는 수동 요청 시에만 조회합니다.
- 도보·자전거에서 오르막 고려 또는 자전거길만 타기를 선택하면 두 좌표를 [BRouter](https://brouter.de/brouter-web/)로 보내 추천 경로를 구합니다. 오르막에 추가 비용을 적용하며 자전거길 전용은 모든 구간의 도로 태그를 확인합니다. 연결을 확인할 수 없으면 일반 도로로 대체하지 않습니다.
- [OpenStreetMap 벡터 지도](https://operations.osmfoundation.org/policies/vector/)에서 장소는 종류별 아이콘으로, 지하철역은 노선색을 입힌 전동차로 표시합니다. 버스 정류장은 기본으로 숨기며, 지도 도구에서 켜고 확대하면 볼 수 있습니다. 길찾기 경로의 버스 구간과 승하차 정보는 계속 보입니다. 마우스 휠은 포인터를 중심으로 확대·축소하며, 애니메이션은 운영체제 설정과 독립적으로 지도 도구에서 켜고 끌 수 있습니다. 자동차의 실시간 교통 상황은 [서울 TOPIS](https://topis.seoul.go.kr/map/openTrafficMap.do)에서 화면에 보이는 서울 도로의 소통 정보를 1분마다 갱신합니다. 경로와 예상 소요 시간에는 반영하지 않습니다.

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
npm test           # lint + 오프라인 단위 시험
```

예시 데이터와 변환 결과는 저장소에 넣지 않습니다. 로컬에서 예시를 만들려면 Docker가 필요하며 `npm run setup`(점검 → 공간 서버 → 원본 수집·변환 → 검사)을 씁니다. 위치·경계 조회에는 `.env`의 VWorld 키가 필요합니다([`.env.example`](.env.example)).

## 공개 사이트의 범위와 한도

- **파일 보관** — 웹, MCP 앱, QGIS에서 올린 변환 원본과 결과는 첫 다운로드 완료 10분 후와 변환 완료 30분 후 중 이른 시점부터 삭제 대상입니다. 결과는 바로 내려받으세요.
- 업로드한 데이터는 파일로만 제공합니다. 새 공간 서비스(WMS 등)는 발행할 수 없습니다.
- 원본을 출처에서 새로 받아 처리하는 작업(수집·변환 재실행), URL 가져오기, 서버 파일 경로 읽기는 지원하지 않습니다.
- Cesium for Unreal 엔진 화면은 비활성화되어 있습니다.
- 업로드 한도 — 파일 200MB, 접속자별 하루 1GiB, 서버 전체 동시 변환 1개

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
