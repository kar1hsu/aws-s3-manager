<template>
  <el-dialog :title="$t('app.help')" :model-value="visible" width="500px" append-to-body @update:model-value="$emit('update:visible', $event)">
    <div v-for="(step, index) in steps" :key="step.title" class="guide-step"><span class="guide-step__number">0{{ index + 1 }}</span><div><h3>{{ $t(step.title) }}</h3><p>{{ $t(step.text) }}</p></div></div>
    <template #footer><el-button @click="$emit('update:visible', false)">{{ $t('common.close') }}</el-button></template>
  </el-dialog>
</template>
<script>
export default {
  name: 'QuickGuide',
  props: { visible: Boolean },
  emits: ['update:visible'],
  data: () => ({
    steps: [
      { title: 'guide.connections', text: 'guide.connectionText' },
      { title: 'guide.files', text: 'guide.fileText' },
      { title: 'guide.upload', text: 'guide.uploadText' }
    ]
  })
}
</script>
<style scoped>
.guide-step { display: flex; gap: 18px; margin: 0 0 25px; }
.guide-step__number { color: var(--accent); font: 12px var(--font-mono); padding-top: 4px; }
h3 { margin: 0 0 7px; color: var(--text); font-size: 14px; font-weight: 550; }
p { margin: 0; color: var(--text-secondary); font-size: 12px; line-height: 1.9; }
</style>
