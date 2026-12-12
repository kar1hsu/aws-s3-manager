<template>
  <div class="page-config">
    <PageHeader :title="$t('app.config')" />

    <div class="config-layout" v-loading="!configLoaded || switching">
      <aside class="config-sidebar">
        <ProfileList
          :profiles="profiles"
          :selected-id="selectedProfileId"
          :disabled="saving || testing || switching"
          @select="onSwitchProfile"
          @add="onAddProfile"
          @remove="onRemoveProfile"
          @sort="orderVisible = true"
        />
      </aside>

      <ProfileOrderDialog
        v-model:visible="orderVisible"
        :profiles="profiles"
        :saving="$store.state.switchingProfile"
        @save="onSaveOrder"
      />

      <section class="connection-editor" :aria-label="$t('config.editor')">
        <div class="editor-heading">
          <div>
            <h2>{{ form.name || $t('config.draft') }}</h2>
          </div>
        </div>

        <ConnectionForm
          :key="activeProfileId"
          :model-value="form"
          :regions="regionOptions"
          :saved-access-key="activeProfile?.accessKeyId"
          :saved-secret-key="activeProfile?.secretAccessKey"
          :disabled="saving || testing || switching || orderVisible"
          @update:model-value="updateForm"
          @save="saveConfig"
        />

        <div class="editor-actions">
          <div class="save-state" :class="{ 'is-dirty': isDirty, 'is-success': testResult && testResult.success, 'is-error': testResult && !testResult.success }" aria-live="polite">
            <template v-if="testResult">
              <el-icon><CircleCheck v-if="testResult.success" /><Warning v-else /></el-icon>
              <span>{{ testResult.message }}</span>
            </template>
            <template v-else-if="isDirty">
              <span>{{ $t('config.unsaved') }}</span>
            </template>
          </div>
          <div class="action-buttons">
            <el-button :loading="testing" :disabled="!canTestForm || saving || switching" @click="testConnection">{{ $t('config.test') }}</el-button>
            <el-button type="primary" :loading="saving" :disabled="!canTestForm || testing || switching" @click="saveConfig">
              {{ $t('config.save') }}
            </el-button>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script>
import { t } from '@/i18n'
import { HeadBucketCommand } from '@aws-sdk/client-s3'
import { mapGetters, mapActions } from 'vuex'
import { createS3Client } from '@/utils/s3-client'
import { normalizeS3Endpoint } from '@/utils/s3-endpoint'
import { normalizeBaseUrl } from '@/utils/s3-helpers'
import PageHeader from '@/components/ui/PageHeader.vue'
import ProfileList from '@/components/config/ProfileList.vue'
import ProfileOrderDialog from '@/components/config/ProfileOrderDialog.vue'
import ConnectionForm from '@/components/config/ConnectionForm.vue'

function getRegionOptions() {
  return [
    { value: 'us-east-1', label: t('region.virginia') },
    { value: 'us-west-2', label: t('region.oregon') },
    { value: 'eu-west-1', label: t('region.ireland') },
    { value: 'ap-northeast-1', label: t('region.tokyo') },
    { value: 'ap-northeast-2', label: t('region.seoul') },
    { value: 'ap-southeast-1', label: t('region.singapore') },
    { value: 'ap-southeast-2', label: t('region.sydney') },
    { value: 'ap-south-1', label: t('region.mumbai') },
    { value: 'cn-north-1', label: t('region.beijing') },
    { value: 'cn-northwest-1', label: t('region.ningxia') }
  ]
}

export default {
  name: 'ConfigPage',
  components: { PageHeader, ProfileList, ProfileOrderDialog, ConnectionForm },
  data() {
    return {
      selectedProfileId: '',
      orderVisible: false,
      form: {
        name: '',
        accessKeyId: '',
        secretAccessKey: '',
        region: 'us-east-1',
        endpoint: '',
        bucketName: '',
        cdnBaseUrl: ''
      },
      testing: false,
      saving: false,
      switching: false,
      testResult: null,
      savedSnapshot: ''
    }
  },
  computed: {
    regionOptions: getRegionOptions,
    ...mapGetters(['profiles', 'activeProfileId', 'configLoaded', 'activeProfile']),
    isDirty() { return !!this.savedSnapshot && JSON.stringify(this.form) !== this.savedSnapshot },
    credentials() {
      const saved = this.activeProfile || {}
      return {
        accessKeyId: this.form.accessKeyId.trim() || saved.accessKeyId || '',
        secretAccessKey: this.form.secretAccessKey.trim() || saved.secretAccessKey || ''
      }
    },
    canTestForm() {
      return !!(
        this.credentials.accessKeyId &&
        this.credentials.secretAccessKey &&
        this.form.region.trim() &&
        this.form.bucketName.trim()
      )
    }
  },
  watch: {
    configLoaded(v) {
      if (v) this.syncFromStore()
    },
    activeProfileId(v) {
      if (v && !this.switching) this.syncFromStore()
    }
  },
  mounted() {
    this.selectedProfileId = this.activeProfileId
    this.syncFromStore()
    window.addEventListener('beforeunload', this.preventUnload)
  },
  beforeUnmount() {
    window.removeEventListener('beforeunload', this.preventUnload)
  },
  async beforeRouteLeave(to, from, next) {
    if (this.saving || this.switching) { next(false); return }
    next(await this.confirmDiscard())
  },
  methods: {
    updateForm(value) {
      this.form = value
      this.testResult = null
    },
    preventUnload(event) {
      if (this.isDirty) { event.preventDefault(); event.returnValue = '' }
    },
    async confirmDiscard() {
      if (!this.isDirty) return true
      try {
        await this.$confirm(t('config.discardPrompt'), t('config.discardTitle'), {
          confirmButtonText: t('config.discard'), cancelButtonText: t('config.edit'), type: 'warning', closeOnHashChange: false
        })
        return true
      } catch (e) { return false }
    },
    ...mapActions([
      'saveActiveProfile',
      'switchProfile',
      'addProfile',
      'removeProfile',
      'reorderProfiles'
    ]),
    syncFromStore() {
      const p = this.activeProfile
      if (!p) return
      this.selectedProfileId = this.activeProfileId
      this.form = {
        name: p.name || '',
        accessKeyId: '',
        secretAccessKey: '',
        region: p.region || 'us-east-1',
        endpoint: p.endpoint || '',
        bucketName: p.bucketName || '',
        cdnBaseUrl: (p.cdnBaseUrls && p.cdnBaseUrls[0]) || p.url || ''
      }
      this.savedSnapshot = JSON.stringify(this.form)
      this.testResult = null
    },
    async onSaveOrder(ids) {
      try {
        await this.reorderProfiles(ids)
        this.orderVisible = false
        this.$message.success(t('order.saved'))
      } catch {
        this.$message.error(t('order.failed'))
      }
    },
    async onSwitchProfile(id) {
      if (this.saving || this.testing || this.switching) return
      if (!id || id === this.activeProfileId) return
      if (!(await this.confirmDiscard())) { this.selectedProfileId = this.activeProfileId; return }
      this.switching = true
      try {
        await this.switchProfile(id)
        this.syncFromStore()
      } catch (e) {
        this.$message.error(e.message || t('config.switchFailed'))
        this.selectedProfileId = this.activeProfileId
      } finally {
        this.switching = false
      }
    },
    async onAddProfile() {
      if (!(await this.confirmDiscard())) return
      this.switching = true
      try {
        await this.addProfile()
        this.syncFromStore()
        this.$message.success(t('config.added'))
      } catch (e) {
        this.$message.error(e.message || t('config.addFailed'))
      } finally {
        this.switching = false
      }
    },
    async onRemoveProfile() {
      try {
        await this.$confirm(t('config.removePrompt'), t('config.removeTitle'), { type: 'warning', closeOnHashChange: false })
        this.switching = true
        await this.removeProfile(this.activeProfileId)
        this.syncFromStore()
        this.$message.success(t('common.deleted'))
      } catch (e) {
        if (e !== 'cancel' && e !== 'close') this.$message.error(e.message || t('config.removeFailed'))
      } finally {
        this.switching = false
      }
    },
    buildS3() {
      return createS3Client({
        ...this.credentials,
        region: this.form.region.trim(),
        endpoint: normalizeS3Endpoint(this.form.endpoint)
      })
    },
    async testConnection() {
      if (!this.canTestForm) {
        this.$message.warning(t('config.incomplete'))
        return
      }
      this.testing = true
      this.testResult = null
      let s3
      try {
        s3 = this.buildS3()
        await s3.send(new HeadBucketCommand({ Bucket: this.form.bucketName.trim() }))
        this.testResult = { success: true, get message() { return t('config.connected') } }
        this.$message.success(t('config.testPassed'))
      } catch (e) {
        const statusCode = e.$metadata && e.$metadata.httpStatusCode
        const key = e.name === 'Forbidden' || statusCode === 403
          ? 'config.forbidden'
          : e.name === 'NotFound' || statusCode === 404 ? 'config.notFound' : null
        const detail = e.message
        this.testResult = { success: false, get message() { return key ? t(key) : detail || t('config.failed') } }
        this.$message.error(this.testResult.message)
      } finally {
        if (s3) s3.destroy()
        this.testing = false
      }
    },
    async saveConfig() {
      if (this.saving) return
      if (!this.canTestForm) {
        this.$message.warning(t('config.required'))
        return
      }
      this.saving = true
      try {
        const one = normalizeBaseUrl(this.form.cdnBaseUrl)
        const cdnBaseUrls = one ? [one] : []
        await this.saveActiveProfile({
          name: this.form.name.trim(),
          ...this.credentials,
          region: this.form.region.trim(),
          endpoint: normalizeS3Endpoint(this.form.endpoint),
          bucketName: this.form.bucketName.trim(),
          cdnBaseUrls
        })
        this.syncFromStore()
        this.saving = false
        this.$message.success(t('config.savedMessage'))
        this.$router.push('/files').catch(() => {})
      } catch (error) {
        this.$message.error(t('config.saveError', { error: error.message || error }))
      } finally {
        this.saving = false
      }
    }
  }
}
</script>

<style scoped>
.page-config {
  padding-bottom: 8px;
}
.config-layout {
  display: grid;
  grid-template-columns: 190px minmax(0, 1fr);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.config-sidebar { min-width: 0; border-right: 1px solid var(--line); }
.connection-editor {
  min-width: 0;
}
.editor-heading {
  display: flex;
  align-items: center;
  min-width: 0;
  padding: 17px 22px;
  border-bottom: 1px solid var(--line);
}
.editor-heading > div { min-width: 0; }
.editor-heading h2 {
  margin: 0;
  font-size: 14px;
  line-height: 1.4;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.editor-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 22px;
  background: var(--surface);
  border-top: 1px solid var(--line);
  border-radius: 0 0 var(--radius) 0;
}
.save-state {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.5;
  min-width: 0;
  overflow-wrap: anywhere;
}
.save-state > .el-icon { flex-shrink: 0; margin-top: 2px; font-size: 14px; }
.save-state.is-dirty { color: var(--accent); }
.save-state.is-success { color: var(--success); }
.save-state.is-error { color: var(--danger); }
.action-buttons { display: flex; align-items: center; margin-left: auto; white-space: nowrap; }
@media (max-width: 1050px) {
  .config-layout { grid-template-columns: minmax(0, 1fr); }
  .config-sidebar { border-right: 0; border-bottom: 1px solid var(--line); }
  .editor-actions { border-bottom-left-radius: var(--radius); }
}
@media (max-width: 640px) {
  .editor-heading, .editor-actions { padding: 14px 18px; }
  .action-buttons { width: 100%; }
  .action-buttons .el-button { flex: 1; padding-left: 12px; padding-right: 12px; }
}
</style>
