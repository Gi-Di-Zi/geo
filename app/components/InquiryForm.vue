<script setup lang="ts">
import { inquiryCategories, inquiryMessageLimit, type InquiryCategory } from '#shared/inquiries'

const category = ref<InquiryCategory>('question')
const email = ref('')
const message = ref('')
const consent = ref(false)
const mode = ref<'checking' | 'web' | 'mail'>('checking')
const sending = ref(false)
const busy = computed(() => mode.value === 'checking' || sending.value)
const error = ref('')
const receipt = ref('')
const confirmation = ref<HTMLElement>()
const details = ref<HTMLTextAreaElement>()
let requestId = ''

onMounted(async () => {
  try {
    const result = await $fetch('/api/inquiries', { retry: false, timeout: 5000 })
    mode.value = 'available' in result && result.available ? 'web' : 'mail'
  } catch {
    mode.value = 'mail'
  }
})

watch([category, email, message], () => {
  requestId = ''
  error.value = ''
})

async function submit() {
  if (sending.value || mode.value !== 'web') return

  if (!message.value.trim()) {
    error.value = '문의 내용을 입력해 주세요.'
    details.value?.focus()

    return
  }

  sending.value = true
  error.value = ''

  try {
    requestId ||= crypto.randomUUID()

    const result = await $fetch('/api/inquiries', {
      method: 'POST', retry: false, timeout: 10000,
      body: { requestId, category: category.value, email: email.value, message: message.value, consent: consent.value },
    })

    if (!('id' in result) || !result.id) throw new Error('missing_receipt')
    receipt.value = result.id
    email.value = ''
    message.value = ''
    consent.value = false
    await nextTick()
    confirmation.value?.focus()
  } catch (cause) {
    const status = cause instanceof Error && 'status' in cause ? cause.status : null

    if (status === 429) error.value = '오늘의 문의 한도에 도달했습니다. 내일 다시 시도하거나 이메일을 이용해 주세요.'
    else if (status === 400) error.value = '답변받을 이메일 주소와 문의 내용을 확인해 주세요.'
    else error.value = '접수 여부를 확인할 수 없습니다. 입력한 내용 그대로 다시 시도해 주세요.'
  } finally {
    sending.value = false
  }
}

async function startAgain() {
  category.value = 'question'
  receipt.value = ''
  await nextTick()
  details.value?.focus()
}
</script>

<template>
  <div v-if="receipt" ref="confirmation" class="receipt" role="status" tabindex="-1">
    <strong>문의가 접수됐습니다.</strong>
    <p>입력한 이메일로 답변을 보내드립니다. 문의를 다시 확인할 때는 접수 번호를 알려 주세요.</p>
    <p class="small">접수 번호 <code>{{ receipt }}</code> <CopyButton :text="receipt" /></p>
    <button type="button" class="btn" @click="startAgain">새 문의 작성</button>
  </div>
  <form v-else class="inquiry" method="post" :aria-busy="busy" @submit.prevent="submit">
    <div class="fields">
      <label>문의 유형
        <select v-model="category" :disabled="busy">
          <option v-for="(label, key) in inquiryCategories" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
      <label v-if="mode === 'web'">답변받을 이메일
        <input v-model="email" :disabled="busy" type="email" autocomplete="email" required maxlength="254">
      </label>
    </div>
    <label for="inquiry-body">문의 내용
      <span class="small muted" id="inquiry-tip">원본 파일, 변환 결과 링크, 집 주소와 정확한 좌표는 적지 마세요.</span>
      <textarea id="inquiry-body" ref="details" v-model="message" :disabled="busy" required rows="5"
        :maxlength="inquiryMessageLimit" aria-describedby="inquiry-tip inquiry-count" />
      <span id="inquiry-count" class="small muted">{{ message.length }} / {{ inquiryMessageLimit }}자</span>
    </label>
    <template v-if="mode === 'web'">
      <label class="consent">
        <input v-model="consent" :disabled="busy" type="checkbox" required>
        <span>문의 처리와 답변을 위해 이메일 주소와 문의 내용을 수집하고 이용하는 데 동의합니다.</span>
      </label>
      <NuxtLink class="small" to="/privacy#inquiries" target="_blank" rel="noopener">문의 정보 처리 안내 (새 창)</NuxtLink>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button class="send" :disabled="busy" type="submit">{{ sending ? '접수 중…' : '문의 보내기' }}</button>
        <span class="small">이메일로 직접 문의하려면 <SupportEmail :subject="inquiryCategories[category]" /></span>
      </div>
    </template>
    <p v-else-if="mode === 'checking'" role="status">접수 방법을 확인하고 있습니다. 이메일로도 문의할 수 있습니다. <SupportEmail subject="이용 문의" /></p>
    <template v-else>
      <p class="muted">지금은 이메일로 문의할 수 있습니다. 작성한 내용을 메일 앱에서 확인한 뒤 직접 보내 주세요.</p>
      <div class="actions">
        <SupportEmail class="send" :subject="inquiryCategories[category]" :body="message">메일 앱에서 열기</SupportEmail>
        <CopyButton v-if="message" :text="message" />
        <SupportEmail :subject="inquiryCategories[category]" />
      </div>
    </template>
  </form>
</template>

<style scoped>
.inquiry, .receipt { display: grid; gap: 14px; margin-block: 20px; }
.fields { display: grid; grid-template-columns: minmax(10rem, 1fr) minmax(0, 2fr); gap: 14px; }
label { display: grid; gap: 6px; font-weight: 600; }
label .small { font-weight: 400; }
input, textarea, select {
  min-width: 0; width: 100%; min-height: 44px; font: inherit; font-weight: 400; padding: 8px 12px;
  background: var(--surface); color: var(--ink); border: 1px solid var(--no); border-radius: var(--r-control);
}
textarea { resize: vertical; }
#inquiry-count { justify-self: end; }
.consent { display: flex; align-items: flex-start; font-weight: 400; gap: 10px; cursor: pointer; }
.consent input { flex: none; width: 18px; height: 18px; min-height: 0; margin: 4px 0 0; accent-color: var(--link); }
.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.send { padding: 10px 18px; font: inherit; font-weight: 600; background: var(--link); color: white; border: 0; border-radius: var(--r-control); text-decoration: none; cursor: pointer; }
.send:hover { background: var(--ink); }
.send:disabled { background: var(--ink-2); cursor: wait; }
[role=alert] { color: #a52a21; }
.receipt { justify-items: start; overflow-wrap: anywhere; }
.receipt strong { color: var(--ok); }
@media (max-width: 600px) {
  .fields { grid-template-columns: minmax(0, 1fr); }
  .actions { align-items: stretch; flex-direction: column; text-align: center; }
}
</style>
