<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useAuthStore } from '~/stores/auth'

definePageMeta({
  layout: 'dashboard',
  middleware: 'auth',
  adminOnly: true,
  key: route => route.path,
  validate: route => typeof route.params.id === 'string' && /^[1-9]\d{0,18}$/.test(route.params.id)
})

useHead({ title: '顧客情報編集 | GreenCart' })

const route = useRoute()
const authStore = useAuthStore()
const id = String(route.params.id)
const listLocation = computed(() => ({ path: '/dashboard/customers', query: route.query }))
const detailLocation = computed(() => ({ path: `/dashboard/customers/${id}`, query: route.query }))
const notice = useState('admin-customer-update-notice', () => null)

const { data: customer, status, error, refresh } = await useFetch(`/api/user/admin/customers/${id}`, {
  key: `admin-customer-edit-${id}`,
  transform(response) {
    const detail = response?.data
    if (response?.status !== 'SUCCESS' || !detail ||
        typeof detail.name !== 'string' || typeof detail.email !== 'string' ||
        typeof detail.is_verified !== 'boolean') {
      throw createError({ statusCode: 502 })
    }
    return detail
  }
})

const form = reactive({ name: '', phone: '', address: '', lat: '', lng: '', is_verified: null })
const saving = ref(false)
const saved = ref(false)
const fieldErrors = ref({})
const saveError = ref('')
const needsSignin = ref(false)

watch(customer, value => {
  if (!value) return
  Object.assign(form, {
    name: value.name,
    phone: value.phone ?? '',
    address: value.address ?? '',
    lat: String(value.lat ?? ''),
    lng: String(value.lng ?? ''),
    is_verified: value.is_verified
  })
}, { immediate: true })

const errorCode = computed(() => error.value?.statusCode ?? error.value?.response?.status)
const errorMessage = computed(() => {
  if (errorCode.value === 400) return '顧客IDが正しくありません。'
  if (errorCode.value === 401) return 'もう一度ログインしてください。'
  if (errorCode.value === 403) return '顧客情報を表示する権限がありません。'
  if (errorCode.value === 404) return '顧客が見つかりませんでした。'
  return '顧客情報を読み込めませんでした。'
})

const fields = [
  { key: 'name', label: 'お名前', type: 'text', required: true },
  { key: 'phone', label: '電話番号', type: 'tel', placeholder: '09012345678' },
  { key: 'address', label: '住所', type: 'text' },
  { key: 'lat', label: '緯度', type: 'text', inputmode: 'decimal', min: -90, max: 90 },
  { key: 'lng', label: '経度', type: 'text', inputmode: 'decimal', min: -180, max: 180 }
]
const inputClass = 'form-control border border-gray-300 rounded-lg px-3 py-2 w-full text-gray-900 focus:border-green-600'

function clearFieldError(key) {
  delete fieldErrors.value[key]
}

function phoneToNumber(raw) {
  let digits = String(raw ?? '').trim().replace(/[\s()-]/g, '')
  if (!digits) return null
  if (digits.startsWith('+81')) digits = digits.slice(3)
  if (digits.startsWith('0')) digits = digits.slice(1)
  const number = Number(digits)
  if (!/^\d+$/.test(digits) || !Number.isSafeInteger(number) || number <= 0) {
    throw new Error('電話番号を正しく入力してください。')
  }
  return number
}

function coordinate(raw, field, errors) {
  const text = String(raw ?? '').trim()
  if (!text) return null
  const value = Number(text)
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ||
      !Number.isFinite(value) || value < field.min || value > field.max) {
    errors[field.key] = `${field.label}は ${field.min} から ${field.max} の範囲で入力してください。`
    return null
  }
  return value
}

function buildPayload() {
  const errors = {}
  const payload = {
    name: form.name.trim(),
    phone: null,
    address: form.address.trim() || null,
    lat: null,
    lng: null,
    is_verified: form.is_verified
  }
  if (!payload.name) errors.name = 'お名前を入力してください。'
  if (typeof payload.is_verified !== 'boolean') errors.is_verified = '認証ステータスを選択してください。'
  try { payload.phone = phoneToNumber(form.phone) }
  catch (err) { errors.phone = err.message }
  for (const field of fields.filter(field => field.min !== undefined)) {
    payload[field.key] = coordinate(form[field.key], field, errors)
  }
  fieldErrors.value = errors
  return Object.keys(errors).length ? null : payload
}

async function handleSubmit() {
  if (saving.value || saved.value || status.value !== 'success' || !customer.value) return
  saveError.value = ''
  needsSignin.value = false
  const payload = buildPayload()
  if (!payload) return

  saving.value = true
  try {
    await authStore.updateCustomer(id, payload)
    saved.value = true
    notice.value = { id, message: '顧客情報を更新しました。' }
    clearNuxtData([ 'admin-customers', `admin-customer-detail-${id}` ])
  } catch (err) {
    const code = err?.response?.status ?? err?.statusCode
    const message = (err?.data ?? err?.response?._data)?.message
    if (code === 422 && Array.isArray(message)) {
      const validKeys = new Set([...fields.map(field => field.key), 'is_verified'])
      const errors = {}
      for (const item of message) {
        const key = String(item?.field ?? '').split('.').pop().toLowerCase()
        const normalized = key === 'isverified' ? 'is_verified' : key
        if (validKeys.has(normalized) && typeof item?.message === 'string') errors[normalized] = item.message
      }
      fieldErrors.value = errors
      saveError.value = '入力内容をご確認ください。'
    } else if (code === 401) {
      needsSignin.value = true
      saveError.value = '顧客情報を更新するには、もう一度ログインしてください。'
    } else if (code === 403) {
      saveError.value = '顧客情報を更新する権限がないか、認証情報が無効です。'
    } else if (code === 404) {
      saveError.value = '顧客が見つかりませんでした。'
    } else {
      saveError.value = typeof message === 'string' && message
        ? message : '顧客情報を更新できませんでした。もう一度お試しください。'
    }
    return
  } finally {
    saving.value = false
  }

  return navigateTo(detailLocation.value, { replace: true })
}
</script>

<template>
  <section class="container">
    <h1 class="mb-2 text-xl">顧客情報編集</h1>
    <nav class="mb-6 text-sm text-gray-600" aria-label="パンくずリスト">
      <NuxtLink to="/dashboard" class="text-green-600">ダッシュボード</NuxtLink>
      <span aria-hidden="true"> / </span>
      <NuxtLink :to="listLocation" class="text-green-600">顧客一覧</NuxtLink>
      <span aria-hidden="true"> / </span>
      <NuxtLink :to="detailLocation" class="text-green-600">顧客詳細</NuxtLink>
      <span aria-hidden="true"> / </span>
      <span aria-current="page">顧客情報編集</span>
    </nav>

    <div class="card card-lg">
      <div v-if="status === 'idle' || status === 'pending'" class="p-4 md:p-6" role="status">
        顧客情報を読み込んでいます…
      </div>
      <div v-else-if="error" class="p-4 md:p-6">
        <p class="text-red-600" role="alert">{{ errorMessage }}</p>
        <NuxtLink v-if="errorCode === 401" to="/auth/signin" class="text-green-600">ログイン画面へ</NuxtLink>
        <button v-else-if="!errorCode || errorCode >= 500" type="button" class="btn border-gray-300" @click="refresh()">
          もう一度読み込む
        </button>
        <NuxtLink :to="listLocation" class="btn border-gray-300">一覧に戻る</NuxtLink>
      </div>
      <form v-else-if="customer" class="p-4 md:p-6" novalidate :aria-busy="saving" @submit.prevent="handleSubmit">
        <h2 class="mb-4 text-lg">顧客情報</h2>
        <div class="mb-4 flex items-center gap-3 border-b border-gray-200 pb-4">
          <span class="flex w-16 h-16 items-center justify-center rounded-full bg-green-50 text-green-600">
            <Icon name="tabler:user" size="28" aria-hidden="true" />
          </span>
          <div>
            <p class="mb-1 font-medium">{{ customer.name }}</p>
            <p class="mb-0 text-sm text-gray-600">顧客ID: {{ id }}</p>
          </div>
        </div>
        <p v-if="saveError" class="mb-4 rounded-lg bg-red-50 p-4 text-sm text-red-800" role="alert">{{ saveError }}</p>
        <NuxtLink v-if="needsSignin" to="/auth/signin" class="inline-block mb-4 text-green-600">ログイン画面へ</NuxtLink>
        <p v-if="saved" class="mb-4 text-green-600" role="status">顧客情報を更新しました。</p>
        <fieldset :disabled="saving || saved" class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label for="customer-email" class="block mb-1 text-sm font-medium text-gray-800">メールアドレス</label>
            <input id="customer-email" :value="customer.email" type="email" readonly :class="[inputClass, 'bg-gray-100']" />
            <p class="mt-1 mb-0 text-sm text-gray-600">メールアドレスは変更できません。</p>
          </div>
          <div>
            <label for="customer-is-verified" class="block mb-1 text-sm font-medium text-gray-800">認証ステータス <span class="text-red-600">*</span></label>
            <select id="customer-is-verified" v-model="form.is_verified" :class="inputClass" required
              :aria-invalid="!!fieldErrors.is_verified" :aria-describedby="fieldErrors.is_verified ? 'customer-is-verified-error' : 'customer-is-verified-hint'"
              @change="clearFieldError('is_verified')">
              <option :value="true">メール認証済み</option>
              <option :value="false">メール未認証</option>
            </select>
            <p v-if="fieldErrors.is_verified" id="customer-is-verified-error" class="mt-1 text-sm text-red-600">{{ fieldErrors.is_verified }}</p>
            <p id="customer-is-verified-hint" class="mt-1 mb-0 text-sm text-gray-600">認証状態を変更する前に本人確認を行ってください。</p>
          </div>
          <div v-for="field in fields" :key="field.key">
            <label :for="`customer-${field.key}`" class="block mb-1 text-sm font-medium text-gray-800">
              {{ field.label }} <span v-if="field.required" class="text-red-600">*</span><span v-else class="text-gray-500">（任意）</span>
            </label>
            <input :id="`customer-${field.key}`" v-model="form[field.key]" :type="field.type" :inputmode="field.inputmode"
              :placeholder="field.placeholder" :required="field.required" :class="inputClass" :aria-invalid="!!fieldErrors[field.key]"
              :aria-describedby="fieldErrors[field.key] ? `customer-${field.key}-error` : undefined" @input="clearFieldError(field.key)" />
            <p v-if="fieldErrors[field.key]" :id="`customer-${field.key}-error`" class="mt-1 mb-0 text-sm text-red-600">{{ fieldErrors[field.key] }}</p>
          </div>
        </fieldset>
        <p class="mt-3 text-sm text-gray-600">任意項目を空欄にして保存すると、登録済みの情報が削除されます。</p>
        <div class="mt-6 flex flex-wrap gap-2">
          <button type="submit" class="btn bg-green-600 text-white border-green-600 hover:bg-green-700 disabled:opacity-50" :disabled="saving || saved">
            {{ saving ? '保存中…' : '変更を保存' }}
          </button>
          <NuxtLink v-if="!saving" :to="detailLocation" class="btn border-gray-300 text-gray-700">{{ saved ? '顧客詳細に戻る' : 'キャンセル' }}</NuxtLink>
        </div>
      </form>
    </div>
  </section>
</template>
