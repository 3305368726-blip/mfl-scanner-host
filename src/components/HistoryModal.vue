<!-- 历史记录管理弹窗 -->
<template>
  <div class="modal-mask" @click.self="$emit('close')">
    <div class="modal">
      <div class="modal-header">
        <span class="modal-title">📋 历史扫描记录</span>
        <button class="close-btn" @click="$emit('close')">✕</button>
      </div>
      <div class="modal-body">
        <div v-if="history.length === 0" class="empty-tip">暂无历史记录</div>
        <div class="rec-list" v-else>
          <div class="rec-row" v-for="rec in history" :key="rec.id">
            <div class="rec-info">
              <span class="rec-label">{{ rec.label || rec.id }}</span>
              <span class="rec-sub">{{ formatTime(rec.timestamp) }} · {{ rec.scanMode }} · 峰值 {{ (rec.peakVal||0).toFixed(2) }} mT</span>
            </div>
            <div class="rec-btns">
              <button class="r-btn load" @click="$emit('load', rec.id)">加载</button>
              <button class="r-btn del"  @click="doDelete(rec.id)">删除</button>
            </div>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-ghost" @click="clearAll">🗑 清空全部</button>
        <button class="btn-ghost" @click="$emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { getHistory, deleteRecord, clearHistory } from '../dataManager.js'

const emit = defineEmits(['close', 'load'])
const history = ref(getHistory())

function formatTime(iso) {
  if (!iso) return '-'
  try { return new Date(iso).toLocaleString('zh-CN') } catch { return iso }
}

function doDelete(id) {
  if (!confirm('确认删除这条记录？')) return
  deleteRecord(id)
  history.value = getHistory()
}

function clearAll() {
  if (!confirm('确认清空所有历史记录？')) return
  clearHistory()
  history.value = []
}

function refresh() {
  history.value = getHistory()
}
defineExpose({ refresh })
</script>

<style scoped>
.modal-mask {
  position: fixed; inset: 0;
  background: rgba(0,0,0,.65); display: flex; align-items: center; justify-content: center;
  z-index: 999;
}
.modal {
  background: var(--panel2); border: 1px solid var(--border2);
  border-radius: 8px; width: 520px; max-height: 70vh;
  display: flex; flex-direction: column; gap: 0;
  box-shadow: 0 8px 32px rgba(0,0,0,.6);
}
.modal-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 14px 16px 10px; border-bottom: 1px solid var(--border);
}
.modal-title { color: var(--accent); font-size: 14px; font-weight: 700; }
.close-btn {
  background: none; border: none; color: var(--dim); font-size: 14px; cursor: pointer;
}
.close-btn:hover { color: var(--red); }

.modal-body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px; }
.modal-body::-webkit-scrollbar { width: 4px; }
.modal-body::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 2px; }
.empty-tip { text-align: center; color: var(--dim); padding: 24px 0; font-size: 13px; }

.rec-list { display: flex; flex-direction: column; gap: 5px; }
.rec-row  {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  background: var(--panel); border: 1px solid var(--border); border-radius: 4px;
  padding: 7px 10px;
}
.rec-info { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.rec-label { font-size: 12px; color: var(--text); font-weight: 700; }
.rec-sub   { font-size: 10px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rec-btns  { display: flex; gap: 5px; flex-shrink: 0; }
.r-btn {
  padding: 3px 10px; border-radius: 3px; font-size: 11px; font-weight: 700;
  border: none; cursor: pointer; transition: opacity .15s;
}
.r-btn.load { background: var(--accent); color: var(--bg); }
.r-btn.del  { background: rgba(255,58,58,.2); color: var(--red); border: 1px solid var(--red); }
.r-btn:hover { opacity: .8; }

.modal-footer {
  display: flex; gap: 8px; justify-content: flex-end;
  padding: 10px 16px; border-top: 1px solid var(--border);
}
.btn-ghost {
  background: transparent; color: var(--dim); border: 1px solid var(--border2);
  border-radius: 4px; padding: 6px 14px; cursor: pointer; font-size: 12px;
  transition: all .15s;
}
.btn-ghost:hover { border-color: var(--accent2); color: var(--accent2); }
</style>
