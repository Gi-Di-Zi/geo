<script setup lang="ts">
import type { FormatSpec } from '#shared/types'

const props = defineProps<{ spec?: FormatSpec; step?: FlowStep }>()
const route = useRoute()
const cat = computed(() => props.spec && categoryOf(props.spec.category))
const at = computed(() => flow.findIndex(s => s.id === props.step))
const viz = vizProject

const externals = [
  { to: '/qgis', name: 'QGIS 연결', badge: '베타', text: '플러그인 · 결과 주소 · 공간 서비스', icon: 'M12 4 3 9l9 5 9-5zM3 14l9 5 9-5' },
  { to: '/ai', name: 'AI 연결 (MCP)', badge: '베타', text: 'Claude·ChatGPT 대화에서 변환·주소 연계', icon: 'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z' },
]

const external = computed(() => externals.some(l => route.path === l.to))

const examples = ref<HTMLElement>()
const developer = ref<HTMLElement>()

const inExamples = computed(() => route.path === mapProject.base || route.path === notesProject.base
  || (route.path.startsWith('/viz') && route.path !== '/viz/upload'))

// 상단 고정 메뉴를 버튼에 맞추되 좁은 화면 양옆에 여백을 둔다.
function placeMenu(event: Event, button: HTMLButtonElement | undefined) {
  if (!('newState' in event) || event.newState !== 'open' || !button || !(event.target instanceof HTMLElement)) return
  const rect = button.getBoundingClientRect()
  const bottom = button.closest('nav')?.getBoundingClientRect().bottom ?? rect.bottom
  const style = event.target.style

  style.top = bottom + 6 + 'px'
  style.right = Math.max(12, Math.min(innerWidth - rect.right, innerWidth - 350)) + 'px'
  style.maxHeight = Math.max(innerHeight - bottom - 18, 0) + 'px'
}

const examplesButton = ref<HTMLButtonElement>()
const developerButton = ref<HTMLButtonElement>()

function closeMenus() {
  examples.value?.hidePopover()
  developer.value?.hidePopover()
}

onMounted(() => window.addEventListener('resize', closeMenus))

onBeforeUnmount(() => window.removeEventListener('resize', closeMenus))
</script>

<template>
  <header class="flow-bar" :style="{ '--c': cat?.color }">
    <nav class="wrap main-nav" aria-label="프로젝트">
      <NuxtLink to="/" class="home" title="소개로" aria-label="데이터 도구 소개로">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5" /></svg>
        데이터 도구
      </NuxtLink>
      <ul class="projects" aria-label="데이터 도구">
        <li v-for="tool in dataTools" :key="tool.to">
          <NuxtLink :to="tool.to" class="project" :aria-current="route.path === tool.to ? 'page' : undefined">{{ tool.name }}</NuxtLink>
        </li>
      </ul>
      <button ref="examplesButton" class="menu-trigger" :class="{ on: inExamples }" popovertarget="examples-menu" type="button">
        데이터 활용 예시<svg class="caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <div id="examples-menu" ref="examples" popover class="menu examples" @beforetoggle="placeMenu($event, examplesButton)">
        <div class="lab">
          <NuxtLink :to="mapProject.base" :aria-current="route.path === '/map' && route.query.tab !== 'analysis' ? 'page' : undefined" @click="closeMenus">
            <b>지도 실험실</b>
            <small>길찾기 · 도착지 · 모임 장소 · 산책 코스</small>
          </NuxtLink>
          <NuxtLink class="analysis-link" :to="analysisExample.to" :aria-current="route.path === '/map' && route.query.tab === 'analysis' ? 'page' : undefined" @click="closeMenus">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 2v9h12m-4-4 4 4-4 4" /></svg>
            <span>{{ analysisExample.name }}<small>주거 · 사업체 · 외지인 방문 지도</small></span>
          </NuxtLink>
        </div>
        <NuxtLink to="/viz" @click="closeMenus">공간 데이터 시각화 예시</NuxtLink>
        <NuxtLink :to="notesProject.base" @click="closeMenus">{{ notesProject.name }}</NuxtLink>
        <NuxtLink to="/viz/sources" @click="closeMenus">데이터 받는 곳</NuxtLink>
      </div>
      <button ref="developerButton" type="button" class="menu-trigger" :class="{ on: external }" popovertarget="ext-menu" aria-label="개발자 도구 · 외부 도구 연결">
        개발자 도구<svg class="caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <div id="ext-menu" ref="developer" popover class="menu developer" @beforetoggle="placeMenu($event, developerButton)">
        <NuxtLink v-for="l in externals" :key="l.to" :to="l.to" class="ext" @click="closeMenus">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="l.icon" /></svg>
          <span><b>{{ l.name }}</b> · {{ l.badge }}<small>{{ l.text }}</small></span>
        </NuxtLink>
      </div>
    </nav>
    <nav v-if="spec && cat" class="wrap inner" aria-label="변환 단계">
      <NuxtLink :to="viz.base" class="brand">{{ viz.name }}</NuxtLink>
      <p class="where">
        <NuxtLink :to="{ path: viz.base, query: { type: cat.id } }" class="chip" title="확장자 다시 고르기"><span class="chip-dot" />{{ cat.name }}</NuxtLink>
        <strong class="ext">{{ spec.extensions[0] }}</strong>
        <span class="name" :title="spec.name">{{ spec.name }}</span>
      </p>
      <ol class="steps">
        <li v-for="(s, i) in flow" :key="s.id" :class="{ done: i < at, now: i === at }" :title="s.text">
          <NuxtLink :to="{ path: stepPath(spec, s.id), query: route.query }" :aria-current="i === at ? 'step' : undefined">
            <span class="no">{{ i < at ? '✓' : i + 1 }}</span><span class="label">{{ s.name }}</span>
          </NuxtLink>
        </li>
      </ol>
      <div class="extra"><slot /></div>
    </nav>
    <div v-else-if="$slots.default" class="wrap extra"><slot /></div>
  </header>
</template>

<style scoped>
.flow-bar { position: sticky; top: 0; z-index: 25; background: var(--surface); border-bottom: 1px solid var(--rule); }

.main-nav, .projects, .project, .home, .menu-trigger, .extra { display: flex; align-items: center; }
.main-nav { gap: clamp(12px, 2vw, 26px); min-height: 60px; }
.home, .project, .menu-trigger { text-decoration: none; white-space: nowrap; letter-spacing: -.02em; }
.home { gap: 7px; color: var(--ink); font-size: 1.125rem; font-weight: 700; min-height: 40px; }
.main-nav svg { width: 22px; height: 22px; flex: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; fill: none; }
.home svg { color: var(--link); width: 26px; height: 26px; }
.projects { align-self: stretch; padding: 0; margin: 0 auto 0 0; gap: clamp(12px, 2.4vw, 30px); list-style: none; }
.projects::before { content: ''; height: 20px; border-left: 1px solid var(--rule); }
.projects li { display: flex; align-self: stretch; }
.project { position: relative; color: var(--ink); font-size: 1rem; font-weight: 600; }
.project[aria-current=page]::after { content: ''; position: absolute; inset: auto 0 -1px; height: 3px; background: var(--link); }
.menu-trigger { padding: 0; gap: 4px; border: 0; background: transparent; color: var(--ink-2); font: 600 .9375rem var(--font); min-height: 40px; cursor: pointer; }
.main-nav .caret { width: 16px; height: 16px; }
.home:hover, .project:hover, .project[aria-current=page], .menu-trigger:hover, .menu-trigger.on, .menu-trigger:has(+ :popover-open) { color: var(--link); }
.menu-trigger:has(+ :popover-open) .caret { transform: rotate(180deg); }
.menu { position: fixed; inset: auto; margin: 0; padding: 6px; width: min(19rem, calc(100vw - 24px)); overflow: auto; border: 1px solid var(--rule); border-radius: var(--r-panel); background: var(--surface); color: var(--ink); box-shadow: 0 12px 32px #16202a24; }
.menu a { display: block; padding: 10px 12px; border-radius: 7px; color: var(--ink); font-size: .9375rem; font-weight: 600; line-height: 1.5; text-decoration: none; }
.menu small { display: block; color: var(--ink-2); font-weight: 400; font-size: .8125rem; margin-top: 3px; }
.menu a:hover, .menu a:focus-visible { background: var(--paper); }
.menu a[aria-current=page] { color: var(--link); background: #eef5ff; }
.menu .analysis-link, .menu .ext { display: flex; align-items: flex-start; gap: 8px; }
.menu .analysis-link svg { width: 16px; color: var(--ink-2); }
.menu .lab { padding-bottom: 6px; margin-bottom: 5px; border-bottom: 1px solid var(--rule); }
.menu.developer { width: min(21rem, calc(100vw - 24px)); }
.menu .ext { align-items: center; gap: 12px; font-weight: 400; }
.menu .ext svg { color: var(--link); }
.extra { gap: 8px; margin-left: auto; }
.extra:empty { display: none; }
.inner { display: flex; align-items: center; gap: 8px 18px; min-height: 56px; flex-wrap: wrap; padding-block: 6px; }
.brand { font-weight: 700; color: var(--ink); text-decoration: none; letter-spacing: -0.02em; white-space: nowrap; }
/* 세로 구분선: 프로젝트 | 유형·확장자, 프로젝트 이름끼리도 같은 선 */
.brand + .where { padding-left: 16px; border-left: 1px solid var(--rule); }
.where { display: flex; align-items: center; gap: 8px; min-width: 0; }
.where .ext { color: var(--c); }
.name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 8rem; }
.steps { list-style: none; margin: 0; padding: 0; display: flex; align-items: center; gap: 4px; }
.steps li { display: flex; align-items: center; gap: 4px; }
.steps li + li::before { content: ''; width: 20px; height: 2px; background: var(--rule); }
.steps li.done + li::before, .steps li.now::before { background: var(--ink); }
.steps a {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px 4px 4px; border-radius: 999px;
  font-size: var(--fs-0); color: var(--ink-2); text-decoration: none; white-space: nowrap;
}
.steps a:hover { background: var(--surface); color: var(--ink); }
.no {
  width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; flex: none;
  border: 1.5px solid var(--rule); background: var(--surface); font-size: 0.75rem;
}
.done a { color: var(--ink); }
.done .no { background: var(--ink); border-color: var(--ink); color: #fff; }
.now a { color: var(--ink); font-weight: 700; background: var(--surface); box-shadow: 0 0 0 1px var(--ink); }
.now .no { border-color: var(--ink); }

@media (max-width: 870px) {
  .main-nav { display: grid; grid-template-columns: 1fr auto auto; gap: 0 20px; }
  .projects { grid-column: 1 / -1; grid-row: 2; margin: 0; }
  .projects::before { display: none; }
  .project { min-height: 42px; }
}
@media (max-width: 768px) {
  .inner { gap: 6px 12px; }
  .steps { order: 3; width: 100%; overflow-x: auto; scrollbar-width: none; }
  .extra { margin-left: 0; }
}
@media (max-width: 560px) {
  .main-nav { gap: 0 12px; }
  .home { font-size: 1rem; gap: 4px; }
  .home svg { width: 20px; height: 20px; }
  .projects { justify-content: space-between; gap: 8px; }
  .project { font-size: .9375rem; }
  .menu-trigger { font-size: .8125rem; gap: 2px; }
  .main-nav .caret { width: 13px; }
  .steps li:not(.now) .label { display: none; }
  .steps li:not(.now) a { padding-right: 4px; }
  .steps li + li::before { width: 12px; }
}
@media (max-width: 370px) {
  .main-nav { padding-inline: 10px; gap: 0 8px; }
  .home { font-size: .875rem; }
  .home svg { display: none; }
  .project { font-size: .875rem; }
}
</style>
