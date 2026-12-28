<script setup lang="ts">
useHead(pageHead('/', 'geo-web-bridge · 공간 데이터 지도와 분석', '내 공간 파일을 웹 지도와 3D로 확인하고 주소와 코드를 변환하세요. 시점별 파일을 비교하거나 서울 자치구 자료로 먼저 체험할 수 있습니다.'))

const base = useRuntimeConfig().app.baseURL

const noteLinks = [
  { id: 'crs', label: '좌표계' },
  { id: 'vtile', label: '벡터 타일' },
  { id: 'raster', label: '래스터' },
  { id: 'tiles3d', label: '3D Tiles' },
  { id: 'bim', label: 'BIM' },
]
</script>

<template>
  <div>
    <FlowSteps />
    <div class="start">
      <div class="wrap workspace">
        <header>
          <h1>내 공간 파일을<br>지도에서 확인하세요</h1>
          <nav aria-label="데이터 도구">
            <NuxtLink v-for="tool in dataTools" :key="tool.to" :to="tool.to" class="action"
              :aria-label="tool.name" :aria-describedby="'detail-' + tool.id">
              <svg class="symbol" viewBox="0 0 32 32" aria-hidden="true">
                <g v-if="tool.id === 'upload'">
                  <path d="M3 8l9-4 8 4 9-4v20l-9 4-8-4-9 4zM12 4v20m8-16v20" />
                  <circle cx="16" cy="15" r="4" />
                </g>
                <g v-else-if="tool.id === 'link'">
                  <path d="M26 13c0 7-10 16-10 16S6 20 6 13a10 10 0 0 1 20 0Z" />
                  <circle cx="16" cy="13" r="3.5" />
                </g>
                <g v-else>
                  <path d="M4 16a12 12 0 1 1 3.5 8.5M3 9l1 7 7-1m5-6v7l5 3" />
                </g>
              </svg>
              <span>
                <strong>{{ tool.name }}</strong>
                <span :id="'detail-' + tool.id" class="detail">{{ tool.description }}</span>
              </span>
              <svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
            </NuxtLink>
          </nav>
        </header>
        <SeoulExample />
      </div>
    </div>

    <div class="wrap resources">
      <section class="examples" aria-labelledby="examples-title">
        <header>
          <h2 id="examples-title">대표 예시</h2>
          <nav aria-label="시작">
            <NuxtLink to="/viz#examples">처리 단계 보기</NuxtLink>
            <NuxtLink :to="vizProject.base">전체 형식 보기</NuxtLink>
          </nav>
        </header>
        <ul>
          <li v-for="example in vizExamples" :key="example.id">
            <NuxtLink :to="example.to">
              <img :src="base + example.thumb" :alt="example.alt" width="640" height="400">
              <strong>{{ example.name }}</strong>
              <span>{{ example.summary }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <div class="references">
        <section aria-labelledby="more-title">
          <h2 id="more-title">데이터 활용 예시</h2>
          <NuxtLink :to="mapProject.base" class="map-link">{{ mapProject.name }} 열기</NuxtLink>
          <p>서울의 주거·상권·교통 자료를 살펴보세요.</p>
          <NuxtLink to="/viz/why">공간 데이터 처리 입문</NuxtLink>
          <NuxtLink to="/viz/sources">공개 자료 출처</NuxtLink>
          <NuxtLink to="/link/reference">주소·코드 기준자료</NuxtLink>
        </section>
        <section aria-labelledby="notes-title">
          <h2 id="notes-title"><NuxtLink :to="notesProject.base">{{ notesProject.name }}</NuxtLink></h2>
          <p>지도에 쓰이는 용어를 그림과 비교표로 익혀 보세요.</p>
          <div class="topics">
            <NuxtLink v-for="note in noteLinks" :key="note.id" :to="notesProject.base + '#' + note.id">{{ note.label }}</NuxtLink>
          </div>
        </section>
        <section aria-labelledby="developer-title">
          <h2 id="developer-title">개발자 도구</h2>
          <NuxtLink to="/qgis">QGIS 플러그인</NuxtLink>
          <p>레이어를 웹 지도로 만들고 주소를 위치와 연결합니다.</p>
          <NuxtLink to="/ai">AI 대화에서 쓰기 (MCP)</NuxtLink>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.start { background: var(--surface); border-bottom: 1px solid var(--rule); }
.workspace {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr); align-items: center;
  gap: clamp(40px, 6vw, 88px); padding-block: clamp(36px, 4vw, 60px);
}
h1 { font-size: clamp(2rem, 3.5vw, 3.125rem); letter-spacing: -.035em; line-height: 1.25; }
.workspace nav { margin-top: clamp(24px, 3vw, 40px); }
.action {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 20px; align-items: center;
  min-height: 100px; padding-block: 18px; border-bottom: 1px solid var(--rule);
  color: var(--ink); text-decoration: none;
}
.action:first-child { border-top: 1px solid var(--rule); color: var(--link); }
.action strong { font-size: 1.375rem; line-height: 1.35; letter-spacing: -.025em; }
.detail { display: block; color: var(--ink-2); font-size: .9375rem; line-height: 1.55; margin-top: 4px; }
.action svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.symbol { width: 34px; color: var(--link); }
.action:nth-child(2) .symbol { color: #087465; }
.action:nth-child(3) .symbol { color: #614fba; }
.arrow { width: 24px; }
.action:is(:hover, :focus-visible) strong, .resources a:hover { text-decoration: underline; text-underline-offset: 4px; }
.action:is(:hover, :focus-visible) { color: var(--link); }
.resources { padding-block: 40px 56px; }
.resources a { text-decoration: none; }
.examples header { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px 24px; align-items: baseline; }
h2 { font-size: var(--fs-3); letter-spacing: -.025em; }
.examples nav, .topics { display: flex; flex-wrap: wrap; gap: 4px 20px; }
.examples nav a, .references a { font-size: .9375rem; font-weight: 600; padding-block: 6px; }
.examples ul, .references { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 32px; }
.examples ul { list-style: none; margin: 20px 0 0; padding: 0; }
.examples li a { display: grid; gap: 4px; color: var(--ink); }
.examples img { width: 100%; height: auto; aspect-ratio: 2.2; object-fit: cover; border-radius: var(--r-tile); margin-bottom: 8px; }
.examples strong { font-size: var(--fs-2); line-height: 1.5; }
.examples li span, .references p { font-size: .9375rem; color: var(--ink-2); }
.references { border-top: 1px solid var(--rule); margin-top: 40px; padding-top: 32px; }
.references section { display: flex; flex-direction: column; align-items: flex-start; }
.references h2, .references h2 a { font-size: var(--fs-2); color: var(--ink); font-weight: 700; margin-bottom: 12px; }
.references p { margin-bottom: 8px; }
.topics { gap: 4px 16px; }
@media (max-width: 1000px) {
  .workspace, .examples ul, .references { gap: 24px; }
  .action { gap: 12px; }
  .action strong { font-size: var(--fs-2); }
}
@media (max-width: 760px) {
  .workspace { grid-template-columns: minmax(0, 1fr); padding-block: 28px; }
  h1 { font-size: clamp(1.75rem, 7.8vw, 2.25rem); }
  .action { min-height: 88px; padding-block: 14px; }
  .action strong { font-size: 1.125rem; }
  .detail { font-size: var(--fs-0); }
  .symbol { width: 28px; }
  .arrow { width: 20px; }
  .resources { padding-block: 28px 36px; }
  .references, .examples ul { grid-template-columns: minmax(0, 1fr); gap: 20px; }
  .examples li a { grid-template-columns: 30% 1fr; column-gap: 16px; align-items: center; }
  .examples img { margin: 0; grid-row: 1 / 3; height: 100%; max-height: 132px; }
  .examples strong { align-self: end; font-size: 1rem; }
  .examples li span { align-self: start; font-size: var(--fs-0); }
  .references { padding-top: 24px; margin-top: 28px; }
}
</style>
