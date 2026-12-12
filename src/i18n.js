import { ref } from 'vue'
import { createI18n } from 'vue-i18n'
import zh from './locales/zh-CN.json'
import en from './locales/en-US.json'

const key = 's3-manager.language'
const choices = ['system', 'zh-CN', 'en-US']

export function resolveLocale(preference, systemLanguage) {
  if (preference === 'zh-CN' || preference === 'en-US') return preference
  return /^zh(?:[-_]|$)/i.test(systemLanguage) ? 'zh-CN' : 'en-US'
}

function readPreference() {
  if (typeof window === 'undefined') return 'system'
  try {
    const value = window.localStorage.getItem(key)
    if (choices.includes(value)) return value
  } catch {
    // A disabled storage area should not prevent startup.
  }
  return 'system'
}

function systemLanguage() {
  if (typeof window === 'undefined') return 'zh-CN'
  return window.electron?.systemLanguage || window.navigator?.language || 'zh-CN'
}

export const languagePreference = ref(readPreference())
const i18n = createI18n({
  legacy: false,
  locale: resolveLocale(languagePreference.value, systemLanguage()),
  fallbackLocale: 'en-US',
  messages: { 'zh-CN': zh, 'en-US': en }
})

export const t = i18n.global.t
export const currentLocale = () => i18n.global.locale.value

function applyLanguage() {
  i18n.global.locale.value = resolveLocale(languagePreference.value, systemLanguage())
  document.documentElement.lang = currentLocale()
  document.title = t('app.title')
}

export function setLanguage(value) {
  if (!choices.includes(value)) return false
  languagePreference.value = value
  applyLanguage()
  try {
    if (value === 'system') window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function installLanguage(app) {
  app.use(i18n)
  applyLanguage()
  window.addEventListener('languagechange', applyLanguage)
}
