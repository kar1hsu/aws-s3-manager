<template>
  <el-config-provider :locale="elementLocale">
    <div class="app-shell" :class="{ 'has-titlebar': isMacDesktop }">
      <div v-if="isMacDesktop" class="window-titlebar"><span>{{ $t('app.title') }}</span></div>
      <AppSidebar :version="version" @help="helpVisible = true" />
      <div class="app-workspace">
        <WorkspaceHeader :switching="switchingProfile" @switch-profile="$emit('switch-profile', $event)" />
        <main v-loading="switchingProfile" class="workspace-main"><div class="workspace-content"><slot /></div></main>
      </div>
      <QuickGuide v-model:visible="helpVisible" />
    </div>
  </el-config-provider>
</template>
<script>
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import en from 'element-plus/es/locale/lang/en'
import AppSidebar from './AppSidebar.vue'
import WorkspaceHeader from './WorkspaceHeader.vue'
import QuickGuide from './QuickGuide.vue'
export default {
  name: 'AppLayout',
  components: { AppSidebar, WorkspaceHeader, QuickGuide },
  props: { version: String, switchingProfile: Boolean },
  emits: ['switch-profile'],
  computed: { elementLocale() { return this.$i18n.locale === 'zh-CN' ? zhCn : en } },
  data: () => ({ helpVisible: false, isMacDesktop: !!window.electron && /Mac/.test(navigator.platform) })
}
</script>
<style scoped>
.app-shell { --sidebar-width: 184px; position: relative; display: flex; height: 100vh; min-height: 600px; overflow: hidden; background: var(--bg); }
.has-titlebar { padding-top: 32px; }
.window-titlebar { position: absolute; inset: 0 0 auto; height: 32px; display: flex; align-items: center; justify-content: center; background: var(--header-bg); color: var(--text-secondary); font-size: 12px; font-weight: 500; user-select: none; -webkit-app-region: drag; }
.window-titlebar::before { content: ""; position: absolute; inset: 0 auto 0 0; width: var(--sidebar-width); background: var(--sidebar); }
.app-workspace { min-width: 0; flex: 1; display: flex; flex-direction: column; }
.workspace-main { flex: 1; min-height: 0; overflow-y: auto; padding: 22px 24px 24px; }
.workspace-content { max-width: 1480px; margin: 0 auto; }
@media (max-width: 1060px) { .app-shell { --sidebar-width: 172px; } .workspace-main { padding: 20px; } }
</style>
