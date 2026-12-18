// 국토교통부 주거실태조사 표 18의 월세 구간 상한(만 원).
export const rentLimits = [10, 15, 20, 25, 30, 35, 40, 50]

export const regions = {
  housing: { file: 'korea-housing-v1.json', count: 17 },
  business: { file: 'korea-business-v1.json', count: 229 },
  visits: { file: 'korea-visits-v1.json', count: 230 },
}

export type Coverage = keyof typeof regions

export type RegionalStats = {
  satisfaction?: number
  rentShares?: Record<number, number>
  employers?: number
  shops?: number
  workers?: number
  visitors?: number
}

export type RegionalTable = Record<string, RegionalStats>

export const seoulFile = 'seoul-areas-v2.json'

export const seoulTopics = [
  { id: 'home', title: '주거 만족도와 월세', note: '2025 서울서베이 · 자치구별 주거 만족도 (10점 만점)' },
  { id: 'social', title: '상권 인기', note: '2026년 2분기 서울시 · 외식업 점포 수, 주말 추정 결제 건수와 전 분기 대비 증감률을 종합한 상대 점수 (100점 만점)' },
  { id: 'employers', title: '10인 이상 사업체', note: '2024 서울시 기본통계 · 행정동별 사업체 수' },
  { id: 'shops', title: '숙박·음식점업', note: '2024 고용노동부 · 자치구별 숙박·음식점업 사업체 수' },
  { id: 'popularity', title: '외지인 방문', note: '2026년 11월 한국관광공사 · 방문 추정 연인원 (중복 포함)' },
  { id: 'walk', title: '산책로 노면과 경사', note: 'OpenFreeMap 도로 자료 · Mapzen 지형 자료' },
  { id: 'traffic', title: '실시간 도로 혼잡도', note: '서울 TOPIS · 화면에 보이는 도로를 1분마다 갱신합니다.' },
] as const

export type SeoulTopic = (typeof seoulTopics)[number]['id']

export type AreaTopic = Exclude<SeoulTopic, 'walk' | 'traffic'>
