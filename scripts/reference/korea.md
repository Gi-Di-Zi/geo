# 지역 비교 지도에 쓰는 전국 기준 자료

`korea-*.csv`와 같은 이름의 경계 기준 파일은 한 쌍입니다. 빌드할 때 `scripts/national-data.ts`에서 시도와 시군구 전체 이름으로 연결하고, 중복·누락·빈 값이나 건수가 다른 경우 빌드를 중단합니다. 비교용 자료는 주거, 사업체, 방문으로 나눠 내려보냅니다.

## 집 구하기

국토교통부 [2025년도 주거실태조사 통계보고서](https://stat.molit.go.kr/portal/cate/statMetaView.do?hRsId=327&hFormId=5403&hSelectId=5403&sFormId=5403)의 일반가구 17개 시도 행을 사용합니다. 표 69에서 주거환경에 ‘대체로 만족’과 ‘매우 만족’이라고 답한 비율을 더합니다. 표 18에서 보증금 있는 월세 가구의 월세액 구간 비율을 상한까지 더합니다. 50만 원 이하는 100%에서 50만 원 초과 비율을 뺍니다. 공표값이 소수점 첫째 자리로 반올림돼 있어 합계에 오차가 있을 수 있습니다. 아파트를 포함한 조사이며 서울의 비아파트 신규 계약 중앙값 및 추천용 월세 상한과 별도로 읽어야 합니다.

## 직장과 만남의 장소 찾기

고용노동부 2024년 사업체노동실태현황 [8개 시](https://kosis.kr/statisticsList/mass/mass_list.jsp?org_id=118&process=statHtml&tbl_id=DT_118N_SAUPM75)와 [9개 도](https://kosis.kr/statisticsList/mass/mass_list.jsp?org_id=118&process=statHtml&tbl_id=DT_118N_SAUPM78)의 229개 시군구가 대상입니다. 전체 산업의 전 규모 사업체 수에서 1~4인 및 5~9인 사업체 수를 뺐습니다. 숙박 및 음식점업은 산업 대분류 I(55~56)의 전 규모 사업체 수를, 종사자는 전체 산업 전 규모의 종사자 수를 썼습니다. 시군구별 원자료 합계는 각 시도 합계와 대조했습니다.

## 모임 장소 정하기

[한국관광공사 한국관광 데이터랩](https://datalab.visitkorea.or.kr/datalab/portal/bda/getInquiryBySexAndAge.do)에서 2026년 11월, 전국 시군구, 전체 성별·연령, 외지인 방문자 수를 선택한 230개 지역의 추정 연인원입니다. [방문자 통계의 정의](https://www.data.go.kr/data/15101972/openapi.do)에 따라 평소 생활권을 벗어난 방문 규모로 해석합니다. 개별 가게 손님 수나 실시간 혼잡도를 뜻하지 않습니다.

## 경계 출처와 가공

본 데이터는 [통계청 통계지리정보서비스(SGIS)](https://sgis.kostat.go.kr)에서 [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do)으로 개방한 행정동 경계를 가공한 것이며(가공 [vuski/admdongkor](https://github.com/vuski/admdongkor)), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)으로 배포됩니다.

- 주거·사업체는 [2024년 12월 31일](https://github.com/vuski/admdongkor/tree/master/ver20241231), 방문은 [2026년 10월 1일](https://github.com/vuski/admdongkor/tree/master/ver20261001) 경계를 사용합니다. 인천의 구 개편과 전남광주 통합 전후를 구분합니다.
- 시도는 `sidonm`, 시군구는 `sidonm`과 `sggnm`을 공백으로 이어 붙여 식별합니다. 시에 속한 일반구는 해당 시로 모으고 세종특별자치시의 시군구명은 세종시로 맞췄습니다.
- 지도용 기준 경계에는 식별자와 경계만 남겼습니다. Mapshaper 0.8.23으로 식별자별 병합 후 섬을 각각 분리해 꼭짓점 6%를 유지하며 단순화하고, 다시 병합해 TopoJSON으로 저장했습니다(`-explode -simplify 6% keep-shapes -dissolve`, 양자화 100000). 확대 시 실제 행정경계와 차이가 있을 수 있습니다.
