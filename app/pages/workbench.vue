<script setup lang="ts">
import Workbench from '../workbench/Workbench.vue'

useHead(pageHead('/workbench', '내 데이터로 지도 만들기 · 위치 검사와 지점 비교', 'CSV와 엑셀 표를 브라우저에서 읽고 위치 오류, 반경 안의 지점과 시군구별 합계를 확인하세요. 결과와 오프라인 도구를 내려받을 수 있습니다.'))
</script>

<template>
  <div>
    <FlowSteps />
    <div class="wrap">
      <ClientOnly>
        <Workbench />
        <template #fallback>
          <h1>내 데이터로 지도 만들기</h1>
          <p>이 기기에서 표와 지도를 준비하고 있습니다.</p>
        </template>
      </ClientOnly>
      <NuxtLink to="/privacy#files">보관과 삭제</NuxtLink>
    </div>
  </div>
</template>
