<template>
  <label class="language-picker">
    <AppIcon name="globe" :size="17" />
    <select :aria-label="$t('app.language')" :value="languagePreference" @change="changeLanguage">
      <option value="system">{{ $t('app.system') }}</option>
      <option value="zh-CN" lang="zh-CN">简体中文</option>
      <option value="en-US" lang="en-US">English</option>
    </select>
    <el-icon aria-hidden="true"><ArrowDown /></el-icon>
  </label>
</template>

<script>
import AppIcon from '@/components/ui/AppIcon.vue'
import { languagePreference, setLanguage } from '@/i18n'

export default {
  name: 'LanguagePicker',
  components: { AppIcon },
  setup: () => ({ languagePreference }),
  methods: {
    changeLanguage(event) {
      if (!setLanguage(event.target.value)) this.$message.warning(this.$t('app.languageNotSaved'))
    }
  }
}
</script>

<style scoped>
.language-picker { position: relative; display: flex; align-items: center; color: #b9bec6; }
.language-picker:hover, .language-picker:focus-within { color: #eeeef0; background: #ffffff0e; border-radius: 5px; }
.language-picker svg, .language-picker .el-icon { position: absolute; pointer-events: none; }
.language-picker > svg { left: 10px; }
.language-picker .el-icon { right: 10px; font-size: 12px; }
.language-picker select { width: 100%; padding: 10px 27px 10px 35px; border: 0; border-radius: 5px; appearance: none; background: transparent; color: inherit; color-scheme: dark; font: inherit; font-size: 12px; cursor: pointer; }
.language-picker select:focus-visible { outline: 2px solid var(--accent); }
.language-picker option { background: var(--sidebar); color: #eeeef0; }
</style>
