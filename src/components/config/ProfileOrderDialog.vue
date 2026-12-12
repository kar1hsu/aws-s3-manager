<template>
  <el-dialog
    :title="$t('order.title')" class="profile-order-dialog" width="460px" append-to-body align-center
    :model-value="visible" :show-close="!saving" :close-on-press-escape="!saving" :close-on-click-modal="false"
    @open="reset" @update:model-value="$emit('update:visible', $event)"
  >
    <div class="order-tools">
      <span>{{ $t('order.hint') }}</span>
      <button type="button" class="sort-by-name" :disabled="saving" @click="sortByName">
        {{ descending ? $t('order.desc') : $t('order.asc') }}
      </button>
    </div>
    <ol ref="list" class="order-list" :aria-label="$t('order.label')" @dragend="endDrag" @dragleave="leaveList">
      <li
        v-for="(item, index) in items" :key="item.id"
        class="order-row" :class="{ dragging: dragging === index, 'drop-before': insertion === index, 'drop-end': insertion === items.length && index === items.length - 1 }"
        :draggable="!saving" @dragstart="startDrag($event, index)"
        @dragover.prevent="dragOver($event, index)" @drop.prevent="drop"
      >
        <svg class="grip" width="14" height="18" viewBox="0 0 14 18" aria-hidden="true">
          <path d="M4 3h.01M10 3h.01M4 9h.01M10 9h.01M4 15h.01M10 15h.01" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
        </svg>
        <div class="order-detail">
          <strong :title="item.name">{{ item.name }}</strong>
          <span :title="item.bucketName">{{ item.bucketName || $t('common.incomplete') }}</span>
        </div>
        <button
          type="button" class="move-up" :title="$t('order.up')" :aria-label="$t('order.moveUp', { name: item.name })"
          :disabled="saving || index === 0" @click="move(index, index - 1, $event)"
        ><el-icon><ArrowUp /></el-icon></button>
        <button
          type="button" class="move-down" :title="$t('order.down')" :aria-label="$t('order.moveDown', { name: item.name })"
          :disabled="saving || index === items.length - 1" @click="move(index, index + 1, $event)"
        ><el-icon><ArrowDown /></el-icon></button>
      </li>
    </ol>
    <template #footer>
      <el-button :disabled="saving" @click="$emit('update:visible', false)">{{ $t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" :disabled="!changed" @click="$emit('save', items.map(item => item.id))">{{ $t('order.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script>
import { t, currentLocale } from '@/i18n'
export default {
  name: 'ProfileOrderDialog',
  props: {
    visible: Boolean,
    saving: Boolean,
    profiles: { type: Array, required: true }
  },
  emits: ['update:visible', 'save'],
  data: () => ({ items: [], descending: false, dragging: null, insertion: null }),
  computed: {
    changed() { return this.items.some((item, index) => item.id !== this.profiles[index]?.id) }
  },
  methods: {
    reset() {
      this.items = this.profiles.map(({ id, name, bucketName }) => ({ id, name: name || t('common.unnamed'), bucketName }))
      this.descending = false
      this.endDrag()
      this.$nextTick(() => { this.$refs.list.scrollTop = 0 })
    },
    sortByName() {
      const direction = this.descending ? -1 : 1
      const collator = new Intl.Collator(currentLocale(), { numeric: true, sensitivity: 'base' })
      this.items.sort((a, b) => direction * collator.compare(a.name, b.name))
      this.descending = !this.descending
      this.$refs.list.scrollTop = 0
    },
    move(from, to, event) {
      if (this.saving || from === to || to < 0 || to >= this.items.length) return
      const [item] = this.items.splice(from, 1)
      this.items.splice(to, 0, item)
      const button = event?.currentTarget
      this.$nextTick(() => {
        const row = this.$refs.list.children[to]
        row.scrollIntoView({ block: 'nearest' })
        if (button && event.detail === 0) {
          const target = button.disabled ? row.querySelector('button:enabled') : button
          target?.focus()
        }
      })
    },
    startDrag(event, index) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('application/x-s3-manager-profile', String(index))
      this.dragging = index
    },
    dragOver(event, index) {
      if (this.dragging === null) return
      const { top, height } = event.currentTarget.getBoundingClientRect()
      this.insertion = index + (event.clientY >= top + height / 2 ? 1 : 0)
    },
    leaveList(event) {
      if (!event.currentTarget.contains(event.relatedTarget)) this.insertion = null
    },
    drop() {
      if (this.dragging !== null && this.insertion !== null) {
        const to = this.insertion > this.dragging ? this.insertion - 1 : this.insertion
        this.move(this.dragging, to)
      }
      this.endDrag()
    },
    endDrag() {
      this.dragging = null
      this.insertion = null
    }
  }
}
</script>

<style scoped>
.order-tools { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: -6px 0 12px; font-size: 13px; }
.sort-by-name, .order-row button { border: 0; background: none; color: var(--text-secondary); }
.sort-by-name { padding: 5px 0; flex-shrink: 0; color: var(--accent-hover); font-size: 13px; }
.sort-by-name:hover { text-decoration: underline; }
.order-list { margin: 0; padding: 0; list-style: none; max-height: min(52vh, 420px); overflow-y: auto; border: 1px solid var(--line); border-radius: var(--radius); }
.order-row { position: relative; display: flex; align-items: center; gap: 4px; padding: 9px 10px 9px 14px; user-select: none; cursor: grab; }
.order-row + .order-row { border-top: 1px solid var(--line); }
.order-row:hover { background: var(--surface-alt); }
.grip { flex-shrink: 0; color: var(--muted); margin-right: 8px; }
.order-detail { display: grid; gap: 3px; min-width: 0; flex: 1; }
.order-detail strong, .order-detail span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.order-detail strong { font-size: 13px; font-weight: 600; color: var(--text); }
.order-detail span { font-size: 12px; color: var(--muted); }
.order-row button { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 4px; font-size: 15px; }
.order-row button:hover:not(:disabled) { color: var(--accent-hover); background: var(--accent-soft); }
.order-row button:disabled { opacity: .32; }
.dragging { background: var(--accent-soft); }
.drop-before { box-shadow: inset 0 2px var(--accent); }
.drop-end { box-shadow: inset 0 -2px var(--accent); }
</style>
