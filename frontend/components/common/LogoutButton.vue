<script setup>
import { ref } from 'vue'
import { useAuthStore } from '~/stores/auth'

defineProps({
  buttonClass: {
    type: String,
    default: 'inline-flex items-center gap-2 text-gray-600 hover:text-green-600'
  }
})

const authStore = useAuthStore()
const logoutError = ref('')

async function handleLogout() {
  if (authStore.signingOut) return

  logoutError.value = ''

  try {
    const completed = await authStore.logout()
    if (!completed) return
  } catch (err) {
    const message = err?.data?.message ?? err?.response?._data?.message
    logoutError.value = typeof message === 'string' && message
      ? message
      : err?.message?.startsWith('ログアウト')
        ? err.message
        : 'ログアウトできませんでした。もう一度お試しください。'
    return
  }

  clearNuxtData()
  clearNuxtState(['admin-customer-notice', 'admin-customer-delete-notice'])

  await navigateTo('/auth/signin', { replace: true })
}
</script>

<template>
  <div>
    <button
      type="button"
      :class="buttonClass"
      :disabled="authStore.signingOut"
      :aria-busy="authStore.signingOut"
      @click="handleLogout"
    >
      <Icon name="tabler:logout" size="18" aria-hidden="true" />
      {{ authStore.signingOut ? 'ログアウト中…' : 'ログアウト' }}
    </button>

    <p v-if="logoutError" class="mt-2 mb-0 text-sm text-red-600" role="alert">
      {{ logoutError }}
    </p>
  </div>
</template>
