
import { defineStore } from 'pinia'

export const useAuthStore = defineStore('auth', {
    state: () => ({
        user: null,
        csrfToken: null,
        loading: false,
        signingOut: false,
        authVersion: 0,
        error: null,
        validationErrors: []
    }),

    getters: {
        isAuthenticated: (state) => Boolean(state.user)
    },

    actions: {

        async signin(email, password) {
            this.loading = true
            this.error = null
            this.validationErrors = []

            try {
                const result = await $fetch('/api/user/auth/signin', {
                    method: 'POST',
                    body: {
                        email,
                        password
                    }
                })

                if (!result?.data?.user) {
                    throw new Error('ログインの応答が正しくありません。')
                }

                this.user = result.data.user
                this.csrfToken = result.data.csrf_token ?? null

                if (import.meta.client && this.csrfToken) {
                    sessionStorage.setItem(
                        'greencart_csrf',
                        this.csrfToken
                    )
                }

                const authenticated = await this.checkAuth()

                if (!authenticated) {
                    throw new Error('ログインセッションを確認できませんでした。')
                }

                return result

            } catch (err) {
                this.user = null

                // $fetch / ofetch menempatkan respons backend di .data
                const payload = err?.data ?? err?.response?._data ?? {}
                const status = err?.response?.status ?? err?.statusCode

                // Mendukung format:
                // { message: [{ field, message }] }
                // { errors: [{ field, message }] }
                // { errors: { email: ["..."] } }
                const rawErrors = Array.isArray(payload.message)
                    ? payload.message
                    : payload.errors ?? []

                if (Array.isArray(rawErrors)) {
                    this.validationErrors = rawErrors
                        .filter(item =>
                            item &&
                            typeof item === 'object' &&
                            item.field &&
                            typeof item.message === 'string'
                        )
                        .map(item => ({
                            field: String(item.field).toLowerCase().split('.').pop(),
                            message: item.message
                        }))
                } else if (rawErrors && typeof rawErrors === 'object') {
                    this.validationErrors = Object.entries(rawErrors)
                        .flatMap(([field, messages]) =>
                            (Array.isArray(messages) ? messages : [messages])
                                .filter(message => typeof message === 'string')
                                .map(message => ({
                                    field: field.toLowerCase().split('.').pop(),
                                    message
                                }))
                        )
                }

                if (this.validationErrors.length === 0) {
                    const backendMessage = [
                        payload.message,
                        payload.error,
                        payload.detail
                    ].find(value => typeof value === 'string' && value.trim())

                    this.error = status >= 500
                        ? 'サーバーエラーが発生しました。しばらくしてからもう一度お試しください。'
                        : backendMessage ||
                        (status ? 'ログインに失敗しました。' : err.message || '接続エラーが発生しました。')
                }

                throw err
            } finally {
                this.loading = false
            }
        },

        async logout() {
            if (this.signingOut) return false

            this.signingOut = true

            try {
                const csrfToken = this.csrfToken ||
                    (import.meta.client
                        ? sessionStorage.getItem('greencart_csrf')
                        : null)

                try {
                    const result = await $fetch('/api/user/auth/signout', {
                        method: 'POST',
                        retry: 0,
                        headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : {}
                    })

                    if (result?.status !== 'SUCCESS') {
                        throw new Error('ログアウトの結果を確認できませんでした。')
                    }
                } catch (err) {
                    const status = err?.response?.status ?? err?.statusCode
                    if (status !== 401) throw err

                    // A 401 can indicate either an expired session or a missing CSRF token.
                    let sessionExpired = false

                    try {
                        await $fetch('/api/user/me', { retry: 0 })
                    } catch (sessionError) {
                        const sessionStatus = sessionError?.response?.status ?? sessionError?.statusCode
                        if (sessionStatus !== 401) throw sessionError
                        sessionExpired = true
                    }

                    if (!sessionExpired) {
                        throw new Error('ログアウトに必要な情報がありません。再ログインしてからお試しください。')
                    }
                }

                this.authVersion++
                this.user = null
                this.csrfToken = null
                this.error = null
                this.validationErrors = []

                if (import.meta.client) {
                    try {
                        sessionStorage.removeItem('greencart_csrf')
                    } catch {
                        // An unavailable browser storage must not undo a completed signout.
                    }
                }

                return true
            } finally {
                this.signingOut = false
            }
        },

        async signup({ name, email, password, password_confirmation }) {
            const result = await $fetch('/api/user/auth/signup', {
                method: 'POST',
                retry: 0,
                body: { name, email, password, password_confirmation }
            })

            if (result?.status !== 'SUCCESS') {
                throw new Error('Invalid signup response')
            }

            return result
        },

        forgotPassword(email) {
            return $fetch('/api/user/auth/forgot-password', {
                method: 'POST',
                retry: 0,
                body: { email }
            })
        },

        resetPassword(token, { password_new, password_confirmation }) {
            return $fetch('/api/user/auth/reset-password', {
                method: 'PATCH',
                retry: 0,
                query: { token },
                body: { password_new, password_confirmation }
            })
        },

        async checkAuth() {
            const version = this.authVersion
            const fetcher = import.meta.server
                ? useRequestFetch()
                : $fetch

            try {
                const result = await fetcher('/api/user/me')

                if (!result?.data) {
                    throw new Error('Respons sesi tidak valid')
                }

                if (version !== this.authVersion) {
                    return Boolean(this.user)
                }

                this.user = result.data
                return true
            } catch (err) {
                if (
                    err.statusCode === 401 ||
                    err.status === 401
                ) {
                    if (version === this.authVersion) {
                        this.user = null
                    }
                    return Boolean(this.user)
                }

                throw err
            }
        },

        async getProfile() {
            const fetcher = import.meta.server
                ? useRequestFetch()
                : $fetch

            const result = await fetcher('/api/user/profile')
            return result.data
        },

        async uploadProfileImage(file) {
            const csrfToken = this.csrfToken ||
                (import.meta.client
                    ? sessionStorage.getItem('greencart_csrf')
                    : null)

            if (!csrfToken) {
                throw createError({ statusCode: 401 })
            }

            const body = new FormData()
            body.append('photo', file)

            const result = await $fetch('/api/user/profile/image-upload', {
                method: 'PATCH',
                retry: 0,
                headers: {
                    'X-CSRF-Token': csrfToken
                },
                body
            })

            const imageURL = result?.data?.image_url

            if (result?.status !== 'SUCCESS' || typeof imageURL !== 'string' || !imageURL.trim()) {
                throw new Error('Invalid profile image upload response')
            }

            return imageURL
        },

        async updateProfile({ name, phone, address, lat, lng }) {
            const csrfToken = this.csrfToken ||
                (import.meta.client
                    ? sessionStorage.getItem('greencart_csrf')
                    : null)

            if (!csrfToken) {
                throw createError({ statusCode: 401 })
            }

            const user = this.user
            const result = await $fetch('/api/user/profile', {
                method: 'PATCH',
                retry: 0,
                headers: {
                    'X-CSRF-Token': csrfToken
                },
                body: { name, phone, address, lat, lng }
            })

            if (result?.status !== 'SUCCESS') {
                throw new Error('Invalid profile update response')
            }

            if (user && this.user === user) {
                user.name = name
            }

            return result
        },

        async createCustomer(payload) {
            const csrfToken = this.csrfToken ||
                (import.meta.client
                    ? sessionStorage.getItem('greencart_csrf')
                    : null)

            if (!csrfToken) {
                throw createError({ statusCode: 401 })
            }

            const result = await $fetch('/api/user/admin/customers', {
                method: 'POST',
                retry: 0,
                headers: {
                    'X-CSRF-Token': csrfToken
                },
                body: payload
            })

            if (result?.status !== 'SUCCESS') {
                throw new Error('Invalid customer create response')
            }

            return result
        },

        async updateCustomer(id, payload) {
            const csrfToken = this.csrfToken ||
                (import.meta.client
                    ? sessionStorage.getItem('greencart_csrf')
                    : null)

            if (!csrfToken) {
                throw createError({ statusCode: 401 })
            }

            const result = await $fetch(`/api/user/admin/customers/${id}`, {
                method: 'PATCH',
                retry: 0,
                headers: { 'X-CSRF-Token': csrfToken },
                body: payload
            })

            if (result?.status !== 'SUCCESS') {
                throw new Error('Invalid customer update response')
            }

            return result
        },

        async deleteCustomer(id) {
            const csrfToken = this.csrfToken ||
                (import.meta.client
                    ? sessionStorage.getItem('greencart_csrf')
                    : null)

            if (!csrfToken) {
                throw createError({ statusCode: 401 })
            }

            const result = await $fetch(`/api/user/admin/customers/${id}`, {
                method: 'DELETE',
                retry: 0,
                headers: {
                    'X-CSRF-Token': csrfToken
                }
            })

            if (result?.status !== 'SUCCESS') {
                throw new Error('Invalid customer delete response')
            }
        }
    },
    getters: {
        isAuthenticated: (state) => Boolean(state.user),

        isAdmin: (state) =>
            Array.isArray(state.user?.role) && state.user.role.includes('admin')
    },


})
