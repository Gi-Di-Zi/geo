<script setup lang="ts">
import { engine, engineOutput, engineShown, viewers } from '#shared/viewers'
import type { FormatSpec, Recipe, StatusEntry, ViewerId } from '#shared/types'
import type { SampleKind } from '~/utils/catalog'

// 실측 현황은 public/ 정적 파일이라 브라우저에서 받는다. 받기 전에는 판정(성공·진행 중)을 그리지 않는다
const { data: status, status: fetchState } = useFetch<StatusEntry[]>(`${useRuntimeConfig().app.baseURL}data/status.json`, { server: false, default: () => [] })
const loaded = computed(() => status.value.length > 0)
const entryOf = (f: FormatSpec) => status.value.find(s => s.format === `${f.category}/${f.id}`)
const recipeState = (f: FormatSpec, id: string) => entryOf(f)?.recipes.find(r => r.id === id)
/** 엔진 렌더러 상태: 대상(3D Tiles·지형 결과) 아니면 null. 레시피 하나라도 성공하면 확인 */
function engineOf(f: FormatSpec) {
  if (!engineShown) return null
  const rs = f.recipes.filter(r => engineOutput(r))
  if (!rs.length) return null
  const states = rs.map(r => recipeState(f, r.id)?.engine)
  return states.includes('done') ? { cls: 'lv-direct', label: '엔진 확인' } : states.includes('failed') ? { cls: 'lv-no', label: '실패' } : { cls: 'lv-untested', label: '진행 중' }
}
/** 뷰어마다 레시피 중 가장 좋은 처리 수준 */
const levelOf = (f: FormatSpec, v: ViewerId) => supportOrder.find(l => f.recipes.some(r => supportOf(f, r, v, recipeState(f, r.id)?.state === 'done') === l))!
/** 표 머리의 뷰어 이름 (MapLibre + Deck.gl은 Deck.gl로 줄인다) */
const viewerShort: Record<ViewerId, string> = { ol: 'OpenLayers', maplibre: 'MapLibre', deck: 'Deck.gl', cesium: 'CesiumJS' }

const groups = computed(() => categories.map(c => ({ cat: c, list: formatsOf(c.id) })).filter(g => g.list.length))
// 닫힌 확장자(샘플 없음)는 세지 않는다
const openFormats = formats.filter(f => !f.closed)
const total = openFormats.reduce((n, f) => n + f.recipes.length, 0)
const states = computed(() => openFormats.flatMap(f => f.recipes.map(r => recipeState(f, r.id)?.state)))
const done = computed(() => states.value.filter(s => s === 'done').length)
const failed = computed(() => states.value.filter(s => s === 'failed').length)
const uploadable = openFormats.filter(f => 'recipes' in f.upload).length
/** 샘플 분류별 확장자 수 */
const kinds = (Object.keys(sampleLabels) as SampleKind[]).map(k => ({ k, n: formats.filter(f => sampleOf(f) === k).length })).filter(x => x.n)

/** 과정 보기 링크: 그 도구를 고른 확장자의 변환 단계 */
const processLink = (f: FormatSpec, id: string) => ({ path: stepPath(f, 'convert'), query: id === f.recipes[0]!.id ? {} : { tool: id } })
/** 변환 칩의 상태: 받기 전 none → 성공 done / 실패 failed / 기록 없음 wip */
function recipeOf(f: FormatSpec, r: Recipe) {
  const s = recipeState(f, r.id)
  if (!loaded.value) return { state: 'none' as const, note: '' }
  if (s?.state === 'done') return { state: 'done' as const, note: `${seconds(s.totalMs!)} · ${bytes(s.bytes!)}` }
  if (s?.state === 'failed') return { state: 'failed' as const, note: `${s.failedStep ?? '출력 확인'} 단계에서 멈춤` }
  return { state: 'wip' as const, note: '진행 중' }
}

// 아직 페이지가 없는 확장자
const planned = [
  { ext: '.indoorgml', note: '실내 공간 표준(IndoorGML). 재배포 가능한 공개 샘플 탐색 중.' },
]
const candidates = 'KML, GPX, DXF, ECW, ASC, HGT, E57, PLY, OBJ, FBX, OSM PBF, COPC'

useHead(pageHead('/viz/status', '확장자별 현황 · 공간 데이터 시각화', '확장자별 처리 현황과 OpenLayers, MapLibre, Deck.gl, CesiumJS의 지원 수준을 표로 비교하세요.'))
</script>

<template>
  <div>
    <FlowSteps />
    <div class="wrap page">
      <h1>확장자별 현황</h1>
      <p class="prose lead">
        확장자마다 샘플 원본, 변환 도구, 웹 뷰어 4종의 처리 수준, 파일 업로드 지원을 한 줄로 봅니다.
        성공한 변환을 누르면 단계별 명령·로그로 이동합니다.
      </p>

      <dl v-if="loaded" class="stats">
        <div><dt>샘플 있는 확장자</dt><dd>{{ openFormats.length }}</dd></div>
        <div><dt>변환 성공</dt><dd>{{ done }}<small> / {{ total }}</small></dd></div>
        <div><dt>진행 중</dt><dd>{{ total - done - failed }}</dd></div>
        <div><dt>파일 업로드 지원</dt><dd>{{ uploadable }}<small> 확장자</small></dd></div>
      </dl>
      <p v-else-if="fetchState === 'error'" class="notice">현황 기록을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>
      <p v-else class="notice muted" aria-live="polite">현황 기록을 불러오는 중…</p>

      <div class="legend small">
        <p class="keys">
          <span class="legend-head">뷰어 칸</span>
          <span v-for="l in supportOrder" :key="l" class="lv-pill" :class="`lv-${l}`">{{ supportLabels[l] }}</span>
        </p>
        <p class="muted">
          변환 도구 중 가장 좋은 처리 수준입니다. 직접 처리 = 원본 형식 그대로 읽음, 변환 후 처리 = 바꾼 결과물을 읽음, 일부 기능만 = 그리지만 빠지는 기능 있음, 진행 중 = 아직 성공한 실행 기록 없음.
        </p>
        <p class="keys">
          <span class="legend-head">샘플</span>
          <template v-for="x in kinds" :key="x.k"><span class="sk" :class="`sk-${x.k}`">{{ sampleLabels[x.k] }} {{ x.n }}</span></template>
        </p>
        <p class="muted">
          국내 기관 원본을 먼저, 없으면 해외 기관 원본, 그다음 다른 형식에서 변환한 샘플을 씁니다. 모두 로그인 없이 받을 수 있고 재배포가 허용된 자료입니다.
          사이트 목록은 <NuxtLink to="/viz/sources">데이터 받는 곳</NuxtLink>.
        </p>
      </div>

      <section v-for="g in groups" :key="g.cat.id" class="group" :style="{ '--c': g.cat.color }" :aria-labelledby="`g-${g.cat.id}`">
        <h2 :id="`g-${g.cat.id}`">
          <NuxtLink :to="{ path: '/viz', query: { type: g.cat.id } }">{{ g.cat.name }}</NuxtLink>
          <span class="count small">확장자 {{ g.list.length }}</span>
        </h2>
        <table class="grid">
          <thead class="small muted">
            <tr>
              <th scope="col">확장자 · 샘플</th>
              <th scope="col">변환 도구</th>
              <th v-for="v in viewers" :key="v.id" scope="col" class="vcol">{{ viewerShort[v.id] }}</th>
              <th scope="col" class="ucol">업로드</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="f in g.list" :key="f.id">
              <th scope="row" class="fmt">
                <NuxtLink :to="`/viz/${f.category}/${f.id}`" class="ext">{{ f.extensions.join(' ') }}</NuxtLink>
                <span class="name small">{{ f.name }}</span>
                <span class="sk" :class="`sk-${sampleOf(f)}`">{{ sampleLabels[sampleOf(f)] }}</span>
                <details class="src small">
                  <summary>샘플 출처</summary>
                  <p><a :href="f.collect.url" target="_blank" rel="noopener">{{ f.collect.dataset }}</a></p>
                  <p class="muted">{{ sourceOf(f.collect.source)?.name }} · {{ sourceOf(f.collect.source)?.license }}</p>
                  <p v-if="f.closed" class="muted">샘플 없음: {{ f.closed }}</p>
                  <p v-else-if="f.collect.derived" class="muted">잘라 낸 범위: {{ f.collect.derived }}</p>
                  <p v-if="f.collect.converted" class="muted">변환: {{ f.collect.converted }}</p>
                  <p v-if="f.noDomestic" class="muted">국내 원본: {{ f.noDomestic }}</p>
                  <template v-if="entryOf(f)?.raw">
                    <p>
                      원본 {{ bytes(entryOf(f)!.raw!.bytes) }}<template v-if="entryOf(f)!.raw!.files > 1"> · 파일 {{ entryOf(f)!.raw!.files.toLocaleString() }}개</template>
                      · <NuxtLink v-if="entryOf(f)!.published" :to="stepPath(f, 'collect')">원본 받기</NuxtLink><span v-else class="muted">출처에서 직접 받기 (용량·재배포 조건)</span>
                    </p>
                  </template>
                  <template v-if="f.otherSources.length">
                    <p class="muted">다른 경로 {{ f.otherSources.length }}곳</p>
                    <ul class="others">
                      <li v-for="o in f.otherSources" :key="o.source + o.dataset" :title="o.note">
                        <a :href="sourceOf(o.source)?.url" target="_blank" rel="noopener">{{ sourceOf(o.source)?.name }}</a> {{ o.dataset }}
                      </li>
                    </ul>
                  </template>
                </details>
              </th>
              <td class="tools">
                <span class="lbl small muted">변환 도구</span>
                <ul class="recipes">
                  <li v-for="r in f.recipes" :key="r.id">
                    <NuxtLink
                      v-if="recipeOf(f, r).state === 'done' || recipeOf(f, r).state === 'failed'"
                      :to="processLink(f, r.id)" class="rc" :class="recipeOf(f, r).state" :title="recipeOf(f, r).note"
                    ><span aria-hidden="true">{{ recipeOf(f, r).state === 'done' ? '✓' : '✗' }}</span> {{ r.title }}<span class="sr-only"> ({{ recipeOf(f, r).note }})</span></NuxtLink>
                    <span v-else class="rc" :class="recipeOf(f, r).state">{{ r.title }}<small v-if="recipeOf(f, r).state === 'wip'"> · 진행 중</small></span>
                  </li>
                </ul>
                <p v-if="engineOf(f)" class="small engine-row">{{ engine.name }} <span :class="engineOf(f)!.cls">{{ engineOf(f)!.label }}</span></p>
              </td>
              <td v-for="v in viewers" :key="v.id" class="vcol">
                <span class="lbl small muted">{{ viewerShort[v.id] }}</span>
                <span v-if="loaded" class="lv-pill" :class="`lv-${levelOf(f, v.id)}`">{{ supportLabels[levelOf(f, v.id)] }}</span>
                <span v-else class="lv-pill lv-loading" aria-label="불러오는 중">·</span>
              </td>
              <td class="ucol">
                <span class="lbl small muted">업로드</span>
                <span v-if="'accept' in f.upload" class="up yes" :title="f.upload.accept.join(' ')">지원</span>
                <span v-else class="up" :title="f.upload.unsupported">미지원</span>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="group planned" aria-labelledby="g-planned">
        <h2 id="g-planned">추가 예정</h2>
        <ul>
          <li v-for="p in planned" :key="p.ext"><strong>{{ p.ext }}</strong> <span class="muted">{{ p.note }}</span></li>
          <li><strong>후보</strong> <span class="muted">{{ candidates }}</span></li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 40px; padding-bottom: 48px; }
.lead { margin-top: 8px; font-size: var(--fs-1); color: var(--ink-2); line-height: 1.6; }

.stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 24px 0 0; }
.stats div { background: var(--surface); border: 1px solid var(--rule); border-radius: var(--r-tile); padding: 14px 16px; }
.stats dt { font-size: var(--fs-0); color: var(--ink-2); }
.stats dd { margin: 4px 0 0; font-size: var(--fs-4); font-weight: 600; line-height: 1.1; letter-spacing: -0.02em; }
.stats small { font-size: var(--fs-0); font-weight: 400; color: var(--ink-2); }
.notice { margin-top: 24px; padding: 14px 16px; border: 1px dashed var(--rule); border-radius: var(--r-tile); }

.legend { margin-top: 20px; padding: 14px 16px; background: var(--surface); border: 1px solid var(--rule); border-radius: var(--r-tile); display: grid; gap: 6px; }
.legend p { margin: 0; }
.legend .keys { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.legend-head { font-weight: 600; color: var(--ink); min-width: 4.5em; }

/* 처리 수준 캡슐 */
.lv-pill { display: inline-block; padding: 1px 9px; border-radius: 999px; font-size: 0.75rem; font-weight: 500; line-height: 1.6; white-space: nowrap; border: 1px solid transparent; }
.lv-pill.lv-direct { background: #DDF1E4; color: #14532D; }
.lv-pill.lv-converted { background: #EAF5EE; color: var(--ok); border-color: #CBE6D4; }
.lv-pill.lv-partial { background: #FBEFD9; color: #7A4A00; }
.lv-pill.lv-untested { background: #EEF1FA; color: #3A4A7A; border-color: #D5DCF0; }
.lv-pill.lv-no { background: transparent; color: var(--no); border-color: var(--rule); }
.lv-pill.lv-loading { color: var(--no); background: var(--stage); min-width: 3.5em; text-align: center; }

.group { margin-top: 40px; }
.group h2 { display: flex; align-items: baseline; gap: 10px; font-size: var(--fs-2); padding-left: 12px; border-left: 4px solid var(--c, var(--ink)); }
.group h2 a { color: inherit; text-decoration: none; }
.count { font-weight: 400; color: var(--ink-2); }

.grid { width: 100%; margin-top: 12px; border-collapse: separate; border-spacing: 0; background: var(--surface); border: 1px solid var(--rule); border-radius: var(--r-panel); overflow: hidden; }
.grid th, .grid td { padding: 12px 14px; text-align: left; vertical-align: top; border-top: 1px solid var(--rule); }
.grid thead th { border-top: 0; padding-block: 10px; font-weight: 500; background: color-mix(in srgb, var(--c, var(--ink)) 4%, var(--surface)); }
.grid tbody tr:hover { background: color-mix(in srgb, var(--c, var(--ink)) 3%, var(--surface)); }
.vcol { width: 7.5rem; }
.ucol { width: 5.5rem; }

.fmt { width: 15rem; font-weight: 400; }
.fmt > * { display: block; }
.ext { font-size: var(--fs-1); font-weight: 600; font-family: var(--mono); color: color-mix(in srgb, var(--c) 82%, black); text-decoration: none; }
.ext:hover { text-decoration: underline; }
.name { margin: 2px 0 6px; color: var(--ink-2); }
.fmt .sk { display: inline-flex; }
.src { margin-top: 6px; }
.src p { margin: 4px 0 0; }
.others { list-style: none; margin: 2px 0 0; padding: 0; display: grid; gap: 2px; color: var(--ink-2); }
.others a { color: inherit; }

.recipes { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.rc { display: inline-flex; align-items: center; gap: 4px; padding: 2px 10px; border-radius: 999px; font-size: var(--fs-0); line-height: 1.6; text-decoration: none; border: 1px solid var(--rule); color: var(--ink); background: var(--surface); }
.rc.done { border-color: #BFE0CB; background: #F1F9F4; }
.rc.done span[aria-hidden] { color: var(--ok); font-weight: 700; }
.rc.done:hover { border-color: var(--ok); }
.rc.failed { border-color: #F3C5C0; background: #FDF3F2; color: #B42318; }
.rc.wip { border-style: dashed; color: var(--ink-2); }
.rc.wip small { color: #3A4A7A; }
.engine-row { margin: 8px 0 0; padding-top: 6px; border-top: 1px dashed var(--rule); }

.up { font-size: var(--fs-0); color: var(--no); }
.up.yes { color: var(--ok); font-weight: 600; }
.lbl { display: none; }

.planned ul { list-style: none; padding: 0; margin: 12px 0 0; display: grid; gap: 6px; }

/* 좁은 화면: 표 대신 확장자마다 카드 */
@media (max-width: 960px) {
  .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .grid, .grid tbody { display: block; border: 0; background: transparent; }
  .grid thead { display: none; }
  .grid tr { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; padding: 14px; margin-top: 10px; background: var(--surface); border: 1px solid var(--rule); border-radius: var(--r-tile); }
  .grid th, .grid td { display: block; padding: 0; border: 0; width: auto; }
  .fmt, .tools { grid-column: 1 / -1; }
  .lbl { display: block; margin-bottom: 4px; }
}
</style>
