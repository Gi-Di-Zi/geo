<script setup lang="ts">
import { privateParameters } from '#shared/public-pages'
import { observeExpiry } from '#shared/workbench/expiry'

let stopExpiry: (() => void) | undefined

onMounted(() => { stopExpiry = observeExpiry() })

onBeforeUnmount(() => stopExpiry?.())

const route = useRoute()

// 정적 문서와 페이지 내부 이동에서도 검색어나 작업 번호를 다음 요청의 Referer에 담지 않는다.
useHead(() => ({
  meta: privateParameters.some(key => key in route.query)
    ? [{ name: 'referrer', content: 'no-referrer' }, { name: 'robots', content: 'noindex, nofollow' }]
    : [{ name: 'referrer', content: 'strict-origin' }],
}))

// 탭 제목: 페이지 제목 · geo-web-bridge (첫 화면처럼 이미 사이트 이름이 들어 있으면 그대로)
useHead({ titleTemplate: title => (!title ? 'geo-web-bridge' : title.includes('geo-web-bridge') ? title : `${title} · geo-web-bridge`) })
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
