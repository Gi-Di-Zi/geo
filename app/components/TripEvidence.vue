<script setup lang="ts">
import type { District } from '#shared/directions/network'
import type { Journey, TripOptions } from '#shared/directions/transit'

const props = defineProps<{ area: District; order: TripOptions['order']; route?: Journey; peak?: TripOptions['peak'] }>()

const number = (value: number) => value.toLocaleString('ko-KR')
const trains = computed(() => props.route?.legs.flatMap(leg => leg.occupancy ?? []) ?? [])
const buses = computed(() => props.route?.legs.flatMap(leg => leg.boardings ?? []) ?? [])

function change(current: number, previous: number) {
  const percent = (current / previous - 1) * 100

  return (percent > 0 ? '+' : '') + percent.toFixed(1) + '%'
}
</script>

<template>
  <section class="basis" aria-label="추천 근거">
    <h3>{{ area.borough }} {{ area.name }}</h3>
    <template v-if="order === 'home' && area.rent">
      <dl>
        <dt>{{ area.borough }} 주거 만족도</dt><dd>{{ area.satisfaction.toFixed(2) }} / 10점</dd>
        <dt>월세 중앙값</dt><dd>{{ number(area.rent.monthly) }}만 원</dd>
        <dt>보증금 중앙값</dt><dd>{{ number(area.rent.deposit) }}만 원</dd>
        <dt>신규 월세 계약</dt><dd>{{ number(area.rent.contracts) }}건</dd>
      </dl>
      <p>구별 주거 만족도가 높은 순으로, 같은 점수에서는 월세가 낮은 동을 먼저 골랐어요.</p>
      <p>2026년 9~11월 단독·다가구, 연립·다세대, 오피스텔의 신규 계약을 집계했어요. 월세와 보증금은 각각의 중앙값이며, 현재 매물의 가격과 수량은 다를 수 있어요.</p>
      <p>집계 범위 · 법정동 {{ area.rent.legal.join(', ') }}</p>
      <a href="https://data.seoul.go.kr/dataList/OA-15564/F/1/datasetView.do" target="_blank" rel="noopener">2025 서울서베이 가구주 조사</a>
      <a href="https://data.seoul.go.kr/dataList/OA-21276/S/1/datasetView.do" target="_blank" rel="noopener">서울시 부동산 전월세가 정보</a>
    </template>
    <template v-else-if="order === 'popular' && area.social">
      <dl>
        <dt>음식점·카페·주점</dt><dd>{{ number(area.social.shops) }}곳</dd>
        <dt>주말 추정 결제</dt><dd>{{ number(area.social.weekends) }}건</dd>
        <dt>전분기 대비</dt><dd>{{ change(area.social.weekends, area.social.previous) }}</dd>
      </dl>
      <p>2026년 2분기 외식업 점포 수, 주말 추정 결제 건수, 1분기 대비 증감률의 서울 행정동별 순위를 같은 비중으로 반영했어요.</p>
      <p>동네 전체의 상권 통계로, 역이나 정류장 주변의 실시간 방문자 수와는 차이가 있어요.</p>
      <a href="https://data.seoul.go.kr/dataList/OA-22172/S/1/datasetView.do" target="_blank" rel="noopener">서울시 상권분석서비스 · 점포</a>
      <a href="https://data.seoul.go.kr/dataList/OA-22175/S/1/datasetView.do" target="_blank" rel="noopener">서울시 상권분석서비스 · 추정매출</a>
    </template>
    <template v-else-if="order === 'work' && area.workers && area.employers !== undefined">
      <dl>
        <dt>직장인구</dt><dd>{{ number(area.workers) }}명</dd>
        <dt>10인 이상 사업체</dt><dd>{{ number(area.employers) }}곳</dd>
      </dl>
      <p>2026년 2분기 직장인구와 2024년 종사자 10인 이상 사업체 수의 서울 행정동별 순위를 같은 비중으로 반영했어요. 동점이면 직장인구가 많은 동을 먼저 보여줘요.</p>
      <p>사업체 수는 일터가 얼마나 많은지 보여주는 지표예요. 현재 채용 중인 곳의 수와는 차이가 있어요.</p>
      <a href="https://data.seoul.go.kr/dataList/OA-22184/S/1/datasetView.do" target="_blank" rel="noopener">서울시 상권분석서비스 · 직장인구</a>
      <a href="https://stat.eseoul.go.kr/statHtml/statHtml.do?conn_path=I2&amp;orgId=201&amp;tblId=DT_201004_O040003_2015" target="_blank" rel="noopener">서울시 사업체현황 · 종사자 규모별</a>
    </template>
    <template v-if="peak && peak !== 'off'">
      <h3>{{ peak === 'morning' ? '출근 · 07~09시' : '퇴근 · 18~20시' }}</h3>
      <p v-if="trains.length">지하철 최대 {{ Math.max(...trains) }}% · 서울교통공사 1~8호선 2026년 3분기</p>
      <p v-if="buses.length">정류장 월 승차 최대 {{ number(Math.max(...buses)) }}명 · 서울 버스 2026년 11월</p>
    </template>
  </section>
</template>

<style scoped>
.basis { font-size: .8125rem; color: #42566d; line-height: 1.6; word-break: keep-all; }
h3 { font-size: 1rem; color: var(--ink); margin-block: 14px 6px; }
dl { display: grid; grid-template-columns: 1fr auto; row-gap: 8px; padding-block: 12px; margin: 0 0 14px; border-block: 1px solid var(--rule); }
dd { color: var(--ink); font-weight: 700; text-align: right; margin: 0; }
p { margin: 8px 0; }
a { color: var(--blue); display: block; width: fit-content; text-underline-offset: 3px; padding: 5px 0; }
</style>
