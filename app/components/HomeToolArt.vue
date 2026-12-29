<script setup lang="ts">
defineProps<{ tool: typeof dataTools[number]['id'] | 'examples' }>()
</script>

<template>
  <svg viewBox="0 0 320 150" aria-hidden="true" preserveAspectRatio="xMidYMid slice" stroke-linejoin="round" stroke-linecap="round">
    <g v-if="tool === 'upload'">
      <path fill="#e4efff" d="M0 0h320v150H0z" />
      <g fill="none" stroke="#c3dafa">
        <path d="m0 24 300 126M0 67l198 83M48 0l272 114M147 0l173 73M245 0l75 32" />
        <path d="M320 24 20 150M320 67l-198 83M272 0 0 114M173 0 0 73M75 0 0 32" />
      </g>
      <path fill="#3366c4" d="m160 52 104 43-104 44L56 95z" />
      <path fill="#8dbaff" stroke="#fff" stroke-width="2" d="m160 33 104 43-104 44L56 76z" />
      <path fill="#fff" stroke="#558be4" stroke-width="2" d="m160 14 104 43-104 44L56 57z" />
      <path fill="#b3d3ff" d="m159 18 39 16-52 21-39-15zm76 32 20 8-59 24-22-9zM65 57l32-14 35 14-33 14z" />
      <path fill="#4481e7" d="M112 79c13-13 31-12 39-24 7-10 34-7 58-20l17 7c-12 10-53 10-60 20-10 13-30 11-36 25z" />
      <g fill="#154ab2" stroke="#fff" stroke-width="2.5">
        <circle cx="109" cy="55" r="6" /><circle cx="159" cy="34" r="6" /><circle cx="188" cy="68" r="6" />
      </g>
    </g>
    <g v-else-if="tool === 'link'">
      <path fill="#daf3ed" d="M0 0h320v150H0z" />
      <path fill="#b3e2d3" d="M0 0h45L20 51 0 43zM320 17v46l-36 16-14-39zM36 150l21-46 47 20-10 26zm156 0 45-21 9 21z" />
      <g fill="none" stroke="#fff" stroke-width="5">
        <path d="M37-12-6 87M120-8 49 158M168-8 91 157M-9 4l139 61m-147-9 152 64M174-8l53 120m4-119 63 154M164 83l165-73M259 86l31-14 32 71" />
        <path stroke-width="11" d="M-15 95q51-17 109 13t103 11l136-60M81-12 3 161" />
      </g>
      <path fill="#9ddac9" stroke="#15937a" stroke-width="2" d="m128 95 55-24 13 31-55 24z" />
      <ellipse cx="161" cy="100" rx="13" ry="5" fill="#0d705e" />
      <path fill="#068569" stroke="#fff" stroke-width="3" d="M161 99s-34-30-34-53a34 34 0 0 1 68 0c0 23-34 53-34 53z" />
      <circle cx="161" cy="46" r="13" fill="#fff" />
    </g>
    <g v-else-if="tool === 'compare'">
      <path fill="#efecfc" d="M0 0h320v150H0z" />
      <path fill="#e0dbfa" d="M160 0h160v150H160z" />
      <g fill="none" stroke="#fff">
        <path stroke-width="9" d="M-6 117 326 23M25-9l60 167M99-12l62 171M187-12l60 171M259-12l62 171" />
        <path stroke-width="4" d="M-4 67 219-1M58 154l271-77M-5 16 44 5M260 156l62-17" />
      </g>
      <g fill="#c2b9ee">
        <path d="m59 57 46-13 11 31-46 13zm28 59 45-13 7 20-45 13zM0 76l28-8 10 28-38 11zM75 0h20l9 27-17 5z" />
        <path fill="#8773dc" d="m219 18 44-13 9 25-44 13zm28 78 46-13 12 35-46 13zM168 1h13l18 50-31 9z" />
        <path fill="#5942b7" d="m182 83 39-11 19 54-40 11zm72-22 21-6 6 16-21 7z" />
      </g>
      <path stroke="#5d4aba" stroke-width="3" d="M160 0v150" />
      <circle cx="160" cy="75" r="19" fill="#fff" stroke="#5d4aba" stroke-width="2" />
      <path d="m155 70-5 5 5 5m10-10 5 5-5 5" stroke="#5d4aba" stroke-width="3" fill="none" />
    </g>
    <g v-else>
      <path fill="#fff0dc" d="M0 0h320v150H0z" />
      <g fill="none" stroke="#f3d4ad" stroke-width="1.5">
        <path d="M-5 34Q60 88 24 155M-5 12Q87 68 45 155M11-5Q106 49 65 155M50-5Q92 21 96 52M325 142Q277 160 247 105T174-7M325 117Q294 129 268 87T206-6M325 91Q297 104 285 69T236-7M325 62Q310 82 302 51T264-7" />
      </g>
      <g stroke="#fff" stroke-width="3">
        <path fill="#ffc580" d="m66 57 34-32 34 6 20-16 43 6 32 30 27 8-11 29-35 12-17 31-42-9-20 12-40-19-1-27z" />
        <path fill="#ec8c37" d="m66 57 34-32 34 6 9 30-34 17-19 10zM151 122l14-45 41-11 4 34-17 31z" />
        <path fill="#d66222" d="m134 31 20-16 43 6-15 27-39 13z" />
        <path fill="#ffdaa3" d="m143 61 39-13 24 18-41 11-14 45-42-44z" />
        <path fill="#f8ad52" d="m206 66 23-15 27 8-11 29-35 12z" />
        <path fill="none" d="m182 48 24 18M109 78l-18 37" />
      </g>
    </g>
  </svg>
</template>
