<template>
  <el-select
    class="language-picker" :model-value="languagePreference" :aria-label="$t('app.language')"
    placement="top-start" :offset="6" :show-arrow="false" popper-class="language-menu"
    :teleported="false" @change="changeLanguage"
  >
    <template #prefix><AppIcon name="globe" :size="17" /></template>
    <el-option
      v-for="item in languages" :key="item.value" :value="item.value" :label="item.label"
      :data-locale="item.value"
    >
      <span :lang="item.lang">{{ item.label }}</span>
      <el-icon v-if="languagePreference === item.value" aria-hidden="true"><Check /></el-icon>
    </el-option>
  </el-select>
</template>

<script>
import AppIcon from '@/components/ui/AppIcon.vue'
import { languagePreference, setLanguage } from '@/i18n'

export default {
  name: 'LanguagePicker',
  components: { AppIcon },
  setup: () => ({ languagePreference }),
  computed: {
    languages() {
      return [
        { value: 'system', label: this.$t('app.system') },
        { value: 'zh-CN', label: '简体中文', lang: 'zh-CN' },
        { value: 'en-US', label: 'English', lang: 'en-US' }
      ]
    }
  },
  methods: {
    changeLanguage(value) {
      if (!setLanguage(value)) this.$message.warning(this.$t('app.languageNotSaved'))
    }
  }
}
</script>

<style scoped>
.language-picker { width: 100%; --language-accent: #e4a179; }
.language-picker :deep(.el-select__wrapper) {
  min-height: 37px; padding: 0 10px; gap: 8px; border-radius: 5px;
  color: #b9bec6; background: transparent; box-shadow: none; transition: background 120ms;
}
.language-picker :deep(.el-select__wrapper:hover),
.language-picker :deep(.el-select__wrapper.is-focused) { color: #f1f1f2; background: #ffffff0e; }
.language-picker :deep(.el-select__wrapper:has(:focus-visible)) { box-shadow: inset 0 0 0 1px var(--language-accent); }
.language-picker :deep(.el-select__prefix),
.language-picker :deep(.el-select__placeholder),
.language-picker :deep(.el-select__caret) { color: inherit; font-size: 12px; }
.language-picker :deep(.el-select__wrapper:has([aria-expanded="true"]) .el-select__prefix) { color: var(--language-accent); }
.language-picker :deep(.language-menu.el-popper) {
  border: 1px solid #ffffff18; background: #2d3037; border-radius: 8px;
  box-shadow: 0 6px 18px #0003; overflow: hidden;
}
.language-picker :deep(.el-select-dropdown) { background: transparent; box-shadow: none; }
.language-picker :deep(.el-select-dropdown__list) { padding: 4px; }
.language-picker :deep(.el-select-dropdown__item) {
  display: flex; align-items: center; justify-content: space-between;
  height: 32px; padding: 0 10px; border-radius: 5px; color: #e1e3e7; font-size: 12px;
}
.language-picker :deep(.el-select-dropdown__item.is-hovering),
.language-picker :deep(.el-select-dropdown__item:hover) { background: #ffffff0e; color: #fff; }
.language-picker :deep(.el-select-dropdown__item.is-selected) { color: var(--language-accent); font-weight: 500; }
.language-picker :deep(.el-select-dropdown__item .el-icon) { font-size: 15px; }
</style>
