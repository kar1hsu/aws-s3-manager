<template>
  <el-input
    class="credential-input" :class="{ 'has-saved-value': !!savedValue }"
    :model-value="showingSaved ? savedValue : modelValue"
    :type="visible ? 'text' : 'password'" :readonly="showingSaved"
    :placeholder="savedValue ? '••••••••••••••••' : $t('config.enter', { label })"
    :autocomplete="autocomplete" autocapitalize="off" autocorrect="off" :spellcheck="false"
    @update:model-value="update" @keydown.esc="hide"
  >
    <template #suffix>
      <button
        type="button" class="credential-toggle" :title="action" :aria-label="action"
        :disabled="disabled || !(modelValue || savedValue)"
        @mousedown.prevent @click="visible = !visible" @keydown.esc="hide"
      >
        <el-icon aria-hidden="true"><View v-if="visible" /><Hide v-else /></el-icon>
      </button>
    </template>
  </el-input>
</template>

<script>
import { t } from '@/i18n'
export default {
  name: 'CredentialInput',
  props: {
    label: { type: String, required: true },
    modelValue: { type: String, required: true },
    savedValue: { type: String, default: '' },
    autocomplete: { type: String, default: 'off' },
    disabled: Boolean
  },
  emits: ['update:modelValue'],
  data: () => ({ visible: false }),
  computed: {
    // 已保存的凭据仅在明确请求查看时显示，始终与待保存的输入分开。
    showingSaved() { return this.visible && !this.modelValue && !!this.savedValue },
    action() { return t(this.visible ? 'config.hide' : 'config.show', { label: this.label }) }
  },
  watch: {
    '$i18n.locale': 'hide',
    disabled(value) { if (value) this.hide() }
  },
  mounted() {
    window.addEventListener('blur', this.hide)
    document.addEventListener('visibilitychange', this.hide)
  },
  beforeUnmount() {
    window.removeEventListener('blur', this.hide)
    document.removeEventListener('visibilitychange', this.hide)
  },
  methods: {
    hide() { this.visible = false },
    update(value) {
      if (this.showingSaved) return
      if (!value) this.hide()
      this.$emit('update:modelValue', value)
    }
  }
}
</script>

<style scoped>
.has-saved-value :deep(input::placeholder) { color: var(--text-secondary); letter-spacing: 1px; }
.credential-toggle {
  display: grid; place-items: center; width: 28px; height: 28px; margin-right: -5px;
  border: 0; border-radius: 4px; color: var(--muted); background: none; font-size: 16px;
}
.credential-toggle:hover:not(:disabled) { color: var(--accent-hover); background: var(--accent-soft); }
.credential-toggle:disabled { opacity: .45; cursor: default; }
</style>
