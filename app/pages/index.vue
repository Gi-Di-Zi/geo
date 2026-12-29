<script setup lang="ts">
useHead(pageHead('/', '공간 데이터 도구 · geo-web-bridge', '공간 파일을 지도에서 보고 주소와 행정구역 코드를 찾거나 여러 시점의 파일을 비교하세요. 공개 자료를 활용한 지도와 3D 예시도 살펴볼 수 있습니다.'))

const base = useRuntimeConfig().app.baseURL
const exampleCard = useTemplateRef('exampleCard')
const exampleButton = useTemplateRef('exampleButton')
const examplesOpen = ref(false)

function closeOnLeave(event: Event) {
  if (examplesOpen.value && event.target instanceof Node && !exampleCard.value?.contains(event.target)) {
    examplesOpen.value = false
  }
}

function dismissExamples() {
  examplesOpen.value = false
  exampleButton.value?.focus({ preventScroll: true })
}

onMounted(() => {
  document.addEventListener('pointerdown', closeOnLeave)
  document.addEventListener('focusin', closeOnLeave)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeOnLeave)
  document.removeEventListener('focusin', closeOnLeave)
})

const noteLinks = [
  { id: 'crs', label: '좌표계' },
  { id: 'vtile', label: '벡터 타일' },
  { id: 'raster', label: '래스터' },
  { id: 'tiles3d', label: '3D Tiles' },
  { id: 'bim', label: 'BIM' },
]
</script>

<template>
  <div class="wrap home">
    <h1>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5" /></svg>
      공간 데이터 도구
    </h1>
    <nav class="tools" aria-label="데이터 도구">
      <NuxtLink v-for="tool in dataTools" :key="tool.id" :to="tool.to" class="tool"
        :aria-label="tool.name" :aria-describedby="'detail-' + tool.id">
        <HomeToolArt :tool="tool.id" class="art" />
        <div class="copy">
          <strong>
            {{ tool.name }}
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
          </strong>
          <p :id="'detail-' + tool.id" class="description">{{ tool.description }}</p>
        </div>
      </NuxtLink>
      <div ref="exampleCard" class="tool example-card" @keydown.esc="dismissExamples">
        <button ref="exampleButton" type="button" :aria-expanded="examplesOpen" aria-controls="example-links"
          aria-label="데이터 활용 예시" @click="examplesOpen = !examplesOpen">
          <HomeToolArt v-show="!examplesOpen" tool="examples" class="art" />
          <span class="copy">
            <strong>
              데이터 활용 예시
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </strong>
            <span v-show="!examplesOpen" class="description">분석 지도와 시각화 예시, 자료 출처를 살펴봅니다.</span>
          </span>
        </button>
        <ul v-show="examplesOpen" id="example-links">
          <li v-for="link in exampleLinks" :key="link.to">
            <NuxtLink :to="link.to">
              {{ link.name }}
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </nav>

    <section id="examples" tabindex="-1" aria-labelledby="examples-title">
      <h2 id="examples-title">데이터 활용 예시</h2>
      <div class="gallery">
        <SeoulExample />
        <section class="files" aria-labelledby="files-title">
          <h3 id="files-title">대표 예시</h3>
          <ul>
            <li v-for="example in vizExamples" :key="example.id">
              <NuxtLink :to="example.to">
                <img :src="base + example.thumb" :alt="example.alt" width="640" height="400">
                <div>
                  <strong>{{ example.name }}</strong>
                  <p>{{ example.summary }}</p>
                </div>
              </NuxtLink>
            </li>
          </ul>
          <nav aria-label="시작">
            <NuxtLink to="/viz#examples">처리 단계 보기</NuxtLink>
            <NuxtLink :to="vizProject.base">전체 형식 보기</NuxtLink>
          </nav>
        </section>
      </div>
    </section>

    <div class="references">
      <section aria-labelledby="more-title">
        <h3 id="more-title">지도와 공개 자료</h3>
        <NuxtLink :to="mapProject.base">{{ mapProject.name }} 열기</NuxtLink>
        <p>서울의 주거·상권·교통 자료를 살펴보세요.</p>
        <NuxtLink to="/viz/why">공간 데이터 처리 입문</NuxtLink>
        <NuxtLink to="/viz/sources">공개 자료 출처</NuxtLink>
        <NuxtLink to="/link/reference">주소·코드 기준자료</NuxtLink>
      </section>
      <section aria-labelledby="notes-title">
        <h3 id="notes-title"><NuxtLink :to="notesProject.base">{{ notesProject.name }}</NuxtLink></h3>
        <p>지도에 쓰이는 용어를 그림과 비교표로 익혀 보세요.</p>
        <div class="topics">
          <NuxtLink v-for="note in noteLinks" :key="note.id" :to="notesProject.base + '#' + note.id">{{ note.label }}</NuxtLink>
        </div>
      </section>
      <section aria-labelledby="developer-title">
        <h3 id="developer-title">개발자 도구</h3>
        <NuxtLink to="/qgis">QGIS 플러그인</NuxtLink>
        <p>레이어를 웹 지도로 만들고 주소를 위치와 연결합니다.</p>
        <NuxtLink to="/ai">AI 대화에서 쓰기 (MCP)</NuxtLink>
      </section>
    </div>
  </div>
</template>

<style scoped>
.home { padding-top: clamp(28px, 4vw, 56px); }
.home a { text-decoration: none; }
h1, h2, h3, strong { letter-spacing: -.025em; }
h1, .tool strong { display: flex; align-items: center; gap: 12px; }
h1 { font-size: clamp(1.625rem, 3vw, var(--fs-5)); margin-bottom: clamp(20px, 2vw, 28px); }
h1 svg, .tool svg:not(.art) { flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
h1 svg { width: 1em; color: var(--link); }
.tools { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(14px, 1.6vw, 22px); }
.tool {
  color: var(--ink); border: 1px solid var(--rule); border-radius: var(--r-panel);
  background: var(--surface); overflow: hidden;
}
.art { display: block; width: 100%; aspect-ratio: 32 / 15; }
.copy { display: block; padding: clamp(16px, 1.5vw, 22px); }
.tool strong { justify-content: space-between; font-size: clamp(1.125rem, 1.6vw, 1.375rem); line-height: 1.4; }
.tool strong svg { width: 1em; color: var(--ink-2); }
.home p, .description { color: var(--ink-2); font-size: .9375rem; line-height: 1.6; }
.copy .description { display: block; margin-top: 8px; text-wrap: pretty; }
.tool:is(:hover, :focus-within) { border-color: var(--link); }
.tool:is(:hover, :focus-within) strong, .tool:is(:hover, :focus-within) strong svg { color: var(--link); }
.example-card { display: flex; flex-direction: column; min-height: 226px; }
.example-card button {
  display: flex; flex-direction: column; flex: 1; padding: 0; border: 0;
  font: inherit; color: inherit; background: transparent; text-align: left; cursor: pointer;
}
.example-card button[aria-expanded="true"] { flex: none; background: var(--paper); }
.example-card button[aria-expanded="true"] .copy { padding-block: 0; }
.example-card button[aria-expanded="true"] strong { min-height: 44px; }
.example-card button[aria-expanded="true"] svg { transform: rotate(180deg); }
.example-card ul { display: grid; grid-auto-rows: 1fr; flex: 1; margin: 0; padding: 0; list-style: none; }
.example-card li { display: grid; border-top: 1px solid var(--rule); }
.example-card a {
  display: flex; align-items: center; justify-content: space-between; padding-inline: clamp(12px, 1.5vw, 22px);
  font-weight: 600; line-height: 1.3; color: var(--ink); text-wrap: balance;
}
.example-card a svg { width: 1em; color: var(--link); }
.example-card a:is(:hover, :focus-visible) { color: var(--link); background: var(--paper); }
.example-card :focus-visible { outline-offset: -3px; }
#examples { scroll-margin-top: 20px; margin-top: clamp(32px, 4vw, 56px); }
h2 { font-size: clamp(1.375rem, 2vw, 1.75rem); margin-bottom: 20px; }
.gallery, .references { display: grid; gap: clamp(24px, 3vw, 40px); }
.gallery { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.files { background: var(--surface); border-radius: var(--r-panel); padding: 24px; display: flex; flex-direction: column; }
.files ul { margin: 0; padding: 0; list-style: none; flex: 1; display: grid; }
.files li { display: grid; }
.files li + li, .files nav { border-top: 1px solid var(--rule); }
.files li a { display: flex; align-items: center; gap: 20px; padding-block: 16px; color: var(--ink); }
.files img { width: 32%; aspect-ratio: 1.6; height: auto; object-fit: cover; border-radius: var(--r-tile); }
.files strong { font-size: 1.125rem; line-height: 1.45; }
.files p { margin-top: 4px; }
.files nav, .topics { display: flex; flex-wrap: wrap; gap: 4px 20px; }
.files nav { padding-top: 12px; }
.files nav a, .references a { font-size: .9375rem; font-weight: 600; padding-block: 6px; }
.files li a:hover strong, .files nav a:hover, .references a:hover { text-decoration: underline; text-underline-offset: 4px; }
.references { grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--rule); margin-top: 40px; padding-top: 32px; }
.references section { display: flex; flex-direction: column; align-items: flex-start; }
.references h3, .references h3 a { font-size: var(--fs-2); color: var(--ink); font-weight: 700; margin-bottom: 12px; }
.references p { margin-bottom: 8px; }
.topics { gap: 4px 16px; }
@media (max-width: 960px) {
  .tools { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: 1fr; }
  .files { padding: 16px; }
  .files li a { gap: 12px; }
  .files strong { font-size: 1rem; }
  .files p { font-size: var(--fs-0); }
}
@media (max-width: 760px) {
  .gallery, .references { grid-template-columns: minmax(0, 1fr); }
  .references { padding-top: 24px; margin-top: 28px; }
}
@media (max-width: 540px) {
  .tools { gap: 12px; }
  .art { aspect-ratio: 1.8; }
  .copy { padding: 14px 12px 16px; }
  .tool strong { font-size: 1rem; gap: 4px; }
  .copy .description { font-size: var(--fs-0); line-height: 1.5; margin-top: 6px; }
  h2 { margin-bottom: 14px; }
}
@media (max-width: 389px) {
  a.tool strong svg { display: none; }
  .tool strong { font-size: .9375rem; }
  .example-card .copy, .example-card a { padding-inline: 8px; }
}
</style>
