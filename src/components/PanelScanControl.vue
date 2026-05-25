<!-- 自动扫描控制面板 — 操作按钮 + 进度可视化 + 状态指示 -->
<template>
  <PanelWrap title="🎯 自动扫描控制" style="flex:40 1 0">
    <div class="sc-body">
      <!-- 状态指示灯 -->
      <div class="status-line">
        <span class="status-dot" :class="stateClass"></span>
        <span class="status-text" :class="stateClass">{{ stateLabel }}</span>
        <span v-if="engine.runtime.task" class="mode-tag">{{ modeLabel }}</span>
      </div>

      <!-- 任务信息 -->
      <div v-if="engine.runtime.task" class="task-info">
        <div class="info-row">
          <span class="info-label">总点数</span>
          <span class="info-val">{{ engine.runtime.task.totalPoints.toLocaleString() }}</span>
        </div>
        <div class="info-row" v-if="engine.runtime.currentPointIndex > 0">
          <span class="info-label">速率</span>
          <span class="info-val">{{ engine.runtime.pointsPerSecond }} 点/秒</span>
        </div>
      </div>

      <!-- 进度条 -->
      <div v-if="engine.runtime.task && engine.runtime.task.totalPoints > 0" class="progress-section">
        <div class="progress-bar">
          <div
            class="progress-fill"
            :style="{ width: progressPct + '%' }"
            :class="stateClass"
          ></div>
        </div>
        <div class="progress-text">
          <span>{{ engine.runtime.currentPointIndex.toLocaleString() }} / {{ engine.runtime.task.totalPoints.toLocaleString() }}</span>
          <span class="progress-pct">{{ progressPct.toFixed(1) }}%</span>
        </div>
      </div>

      <!-- 实时数据 -->
      <div v-if="engine.runtime.state === 'running' || engine.runtime.state === 'paused'" class="live-data">
        <div class="data-row">
          <span class="data-label">当前位置</span>
          <span class="data-val">
            X{{ lastCoord.x }} Y{{ lastCoord.y }} Z{{ lastCoord.z }}
          </span>
        </div>
        <div class="data-row">
          <span class="data-label">已用时间</span>
          <span class="data-val">{{ formatTime(engine.runtime.elapsedMs) }}</span>
        </div>
        <div class="data-row" v-if="engine.runtime.estimatedRemainingMs > 0">
          <span class="data-label">预估剩余</span>
          <span class="data-val">{{ formatTime(engine.runtime.estimatedRemainingMs) }}</span>
        </div>
      </div>

      <!-- 按钮组 -->
      <div class="btn-group">
        <!-- 注意：开始扫描由 PanelScanParams 面板的按钮触发，此处只管理运行中操作 -->

        <!-- 运行中 → 暂停 -->
        <button
          v-if="engine.runtime.state === 'running'"
          class="sc-btn btn-pause"
          @click="engine.pause()"
        >⏸ 暂停</button>

        <!-- 暂停 → 继续 -->
        <button
          v-if="engine.runtime.state === 'paused'"
          class="sc-btn btn-resume"
          @click="engine.resume()"
        >▶ 继续</button>

        <!-- 运行中/暂停 → 中止 -->
        <button
          v-if="engine.runtime.state === 'running' || engine.runtime.state === 'paused'"
          class="sc-btn btn-abort"
          @click="handleAbort"
        >✕ 中止</button>

        <!-- 终态 → 重置 -->
        <button
          v-if="isTerminal"
          class="sc-btn btn-reset"
          @click="engine.reset()"
        >↻ 重置</button>
      </div>

      <!-- 错误信息 -->
      <div v-if="engine.runtime.error" class="error-box">
        <span class="error-icon">⚠</span>
        <span class="error-text">{{ engine.runtime.error }}</span>
      </div>
    </div>
  </PanelWrap>
</template>

<script setup>
import { computed } from 'vue'
import PanelWrap from './PanelWrap.vue'

const props = defineProps({
  engine:   { type: Object, required: true },
  connected: { type: Boolean, default: false },
})
defineEmits([])

// ── 状态映射 ──
const stateClass = computed(() => {
  const s = props.engine.runtime.state
  if (s === 'running')    return 'running'
  if (s === 'paused')     return 'paused'
  if (s === 'completed')  return 'completed'
  if (s === 'aborted')    return 'aborted'
  if (s === 'error')      return 'error'
  return 'idle'
})

const stateLabel = computed(() => {
  const map = {
    idle:       '空闲',
    planning:   '规划路径…',
    running:    '扫描中',
    paused:     '已暂停',
    completed:  '已完成',
    aborted:    '已中止',
    error:      '错误',
  }
  return map[props.engine.runtime.state] || '未知'
})

const modeLabel = computed(() => {
  const m = props.engine.runtime.task?.mode
  if (m === 'point') return '点扫'
  if (m === 'line')  return '线扫'
  if (m === 'area')  return '面扫'
  return ''
})

const isTerminal = computed(() => {
  const s = props.engine.runtime.state
  return s === 'completed' || s === 'aborted' || s === 'error'
})

const progressPct = computed(() => {
  const task = props.engine.runtime.task
  if (!task || task.totalPoints === 0) return 0
  return Math.min(100, (props.engine.runtime.currentPointIndex / task.totalPoints) * 100)
})

const lastCoord = computed(() => {
  const pts = props.engine.runtime.collectedPoints
  if (pts.length === 0) return { x: '-', y: '-', z: '-' }
  const p = pts[pts.length - 1]
  return {
    x: p.x?.toFixed(1) ?? '-',
    y: p.y?.toFixed(1) ?? '-',
    z: p.z?.toFixed(1) ?? '-',
  }
})

function formatTime(ms) {
  if (ms <= 0) return '-'
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  if (h > 0) return `${h}h ${m % 60}m ${s % 60}s`
  if (m > 0) return `${m}m ${s % 60}s`
  return `${s}s`
}

function handleAbort() {
  if (confirm('确定要中止当前扫描吗？已采集的数据将保留。')) {
    props.engine.abort()
  }
}
</script>

<style scoped>
.sc-body {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  height: 100%;
  overflow-y: auto;
}
.sc-body::-webkit-scrollbar { width: 2px; }
.sc-body::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 2px; }

/* 状态指示 */
.status-line { display: flex; align-items: center; gap: 6px; }
.status-dot {
  width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0;
  background: var(--dim);
}
.status-dot.running   { background: var(--green); box-shadow: 0 0 6px var(--green); animation: pulse 1.2s infinite; }
.status-dot.paused    { background: var(--yellow); box-shadow: 0 0 4px var(--yellow); }
.status-dot.completed { background: var(--accent); }
.status-dot.aborted   { background: var(--red); }
.status-dot.error     { background: var(--red); box-shadow: 0 0 6px var(--red); }
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}

.status-text { font-size: 12px; font-weight: 700; }
.status-text.running   { color: var(--green); }
.status-text.paused    { color: var(--yellow); }
.status-text.completed { color: var(--accent); }
.status-text.aborted   { color: var(--red); }
.status-text.error     { color: var(--red); }
.status-text.idle      { color: var(--dim); }

.mode-tag {
  margin-left: auto; padding: 1px 6px; border-radius: 3px;
  font-size: 10px; font-weight: 700;
  background: rgba(0,212,255,.12); color: var(--accent);
}

/* 任务信息 */
.task-info { display: flex; gap: 8px; }
.info-row  { display: flex; gap: 4px; font-size: 11px; }
.info-label { color: var(--dim); }
.info-val   { color: var(--accent2); font-weight: 700; font-family: 'Consolas',monospace; }

/* 进度条 */
.progress-section { display: flex; flex-direction: column; gap: 2px; }
.progress-bar {
  height: 6px; border-radius: 3px;
  background: var(--panel2); overflow: hidden;
}
.progress-fill {
  height: 100%; border-radius: 3px;
  background: var(--accent);
  transition: width 0.3s ease;
}
.progress-fill.running   { background: var(--green); }
.progress-fill.paused    { background: var(--yellow); }
.progress-fill.completed { background: var(--accent); }
.progress-fill.aborted   { background: var(--red); }
.progress-fill.error     { background: var(--red); }

.progress-text {
  display: flex; justify-content: space-between;
  font-size: 10px; font-family: 'Consolas',monospace;
  color: var(--dim);
}
.progress-pct { color: var(--accent2); }

/* 实时数据 */
.live-data { display: flex; flex-direction: column; gap: 2px; }
.data-row   { display: flex; justify-content: space-between; font-size: 10px; }
.data-label { color: var(--dim); }
.data-val   { color: var(--accent2); font-family: 'Consolas',monospace; }

/* 按钮 */
.btn-group { display: flex; gap: 4px; flex-shrink: 0; }
.sc-btn {
  flex: 1; padding: 6px 0; border: none; border-radius: 3px;
  font-size: 11px; font-weight: 700; cursor: pointer;
  transition: all .15s; white-space: nowrap;
}
.sc-btn:disabled { opacity: .35; cursor: not-allowed; }
.sc-btn:hover:not(:disabled) { opacity: .85; }

.btn-start  { background: var(--accent); color: var(--bg); }
.btn-pause  { background: var(--yellow); color: var(--bg); }
.btn-resume { background: var(--accent); color: var(--bg); }
.btn-abort  { background: var(--red); color: var(--white); }
.btn-reset  { background: var(--border2); color: var(--text); }

/* 错误 */
.error-box {
  display: flex; align-items: flex-start; gap: 4px;
  background: rgba(255,60,60,.1); border: 1px solid rgba(255,60,60,.3);
  border-radius: 3px; padding: 5px 7px; margin-top: 2px;
}
.error-icon { color: var(--red); font-size: 12px; flex-shrink: 0; }
.error-text { color: var(--red); font-size: 10px; line-height: 1.4; word-break: break-all; }
</style>
