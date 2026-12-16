<script setup lang="ts">
defineProps<{ title: string; sections: readonly { id: string; label: string }[] }>()
</script>

<template>
  <div>
    <FlowSteps />
    <div class="wrap guide-page">
      <header>
        <h1>{{ title }}</h1>
        <div class="intro"><slot name="intro" /></div>
      </header>
      <nav aria-label="이 페이지에서">
        <a v-for="section in sections" :key="section.id" :href="'#' + section.id">{{ section.label }}</a>
      </nav>
      <div class="body"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
.guide-page { max-width: 1060px; padding-top: clamp(32px, 6vw, 72px); display: grid; grid-template-columns: 1fr minmax(0, 3fr); gap: 0 6%; }
header { grid-column: 1 / -1; margin-bottom: 36px; }
h1 { font-size: clamp(1.75rem, 4vw, var(--fs-5)); }
.intro { margin-top: 12px; color: var(--ink-2); max-width: 52rem; }
nav { align-self: start; position: sticky; top: 90px; display: grid; border-top: 2px solid var(--ink); }
nav a { display: flex; align-items: center; padding-block: 10px; color: var(--ink); border-bottom: 1px solid var(--rule); text-decoration: none; }
nav a:hover { color: var(--link); text-decoration: underline; }
.body :deep(section) { border-top: 1px solid var(--rule); padding: 24px 0 36px; scroll-margin-top: 116px; }
.body :deep(section:first-child) { border-top: 2px solid var(--ink); }
.body :deep(section:target h2) { color: var(--link); }
.body :deep(h2) { font-size: var(--fs-3); margin-bottom: 14px; }
.body :deep(h3) { font-size: var(--fs-1); margin: 20px 0 4px; }
.body :deep(p + p) { margin-top: 10px; }
.body :deep(a) { overflow-wrap: anywhere; }
.body :deep(ol) { padding-inline-start: 1.4em; margin-block: 12px; }
.body :deep(li + li) { margin-top: 8px; }
@media (max-width: 760px) {
  .guide-page { display: block; }
  header { margin-bottom: 16px; }
  nav { position: static; display: flex; flex-wrap: wrap; gap: 0 18px; border: none; margin-bottom: 16px; }
  nav a { font-size: var(--fs-0); border: none; color: var(--link); text-decoration: underline; }
  .body :deep(section) { scroll-margin-top: 148px; }
  .body :deep(h2) { font-size: var(--fs-2); }
}
</style>
