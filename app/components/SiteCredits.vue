<template>
  <nav class="policy" aria-label="이용 안내">
    <NuxtLink to="/privacy">개인정보처리방침</NuxtLink>
    <NuxtLink to="/help">도움말·문의</NuxtLink>
  </nav>
  <VisitAnalytics />
  <p>만든 사람: <a href="https://github.com/Gi-Di-Zi">Gi-Di-Zi</a> · <a href="https://github.com/Gi-Di-Zi/geo">GitHub 저장소</a> · 코드 MIT</p>
</template>

<style scoped>
.policy { display: flex; flex-wrap: wrap; gap: 4px 20px; }
.policy a { display: inline-flex; align-items: center; min-height: 40px; font-weight: 600; }
</style>
