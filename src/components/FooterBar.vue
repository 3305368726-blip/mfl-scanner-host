<!-- 底部状态栏（含数据保存/导出/历史） -->
<template>
  <div class="footer-inner">
    <!-- 当前峰值 -->
    <div class="card">
      <div class="card-top" style="background:var(--gold)"></div>
      <div class="card-content">
        <span class="card-icon" style="color:var(--gold)">📡</span>
        <div class="card-text">
          <span class="c-label">当前峰值</span>
          <span class="c-val" style="color:var(--gold)">{{ peakVal.toFixed(2) }} mT</span>
          <span class="c-sub">X = {{ peakX.toFixed(1) }} mm</span>
        </div>
      </div>
    </div>

    <!-- 扫描进度 -->
    <div class="card">
      <div class="card-top" style="background:var(--green)"></div>
      <div class="card-content">
        <span class="card-icon" style="color:var(--green)">⏱</span>
        <div class="card-text" style="flex:1">
          <span class="c-label">扫描进度</span>
          <span class="c-val" style="color:var(--green)">{{ pct }}%</span>
          <span class="c-sub">{{ scanMm.toFixed(0) }} / {{ scanTotal }} mm</span>
          <div class="prog-bg">
            <div class="prog-fill" :style="`width:${pct}%`"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- 检出缺陷 -->
    <div class="card">
      <div class="card-top" :style="`background:${alarmBlink ? 'var(--red)' : 'var(--orange)'}`"></div>
      <div class="card-content">
        <span class="card-icon" :style="`color:${alarmBlink ? 'var(--red)' : 'var(--orange)'};transition:color .3s`">🚨</span>
        <div class="card-text">
          <span class="c-label">检出缺陷</span>
          <span class="c-val" :style="peakCount > 0 ? 'color:var(--red)' : 'color:var(--green)'">{{ peakCount }} 个</span>
          <span class="c-sub">SNR: {{ snr.toFixed(1) }} dB</span>
        </div>
      </div>
    </div>

    <!-- 数据速率 -->
    <div class="card">
      <div class="card-top" style="background:var(--accent)"></div>
      <div class="card-content">
        <span class="card-icon" style="color:var(--accent)">📶</span>
        <div class="card-text">
          <span class="c-label">数据速率</span>
          <span class="c-val" style="color:var(--accent)">{{ dataRate.toFixed(2) }} kB/s</span>
          <span class="c-sub">采样: 500 pts/帧</span>
        </div>
      </div>
    </div>

    <!-- 存储 / 回放 -->
    <div class="card">
      <div class="card-top" style="background:var(--accent2)"></div>
      <div class="card-content">
        <span class="card-icon" style="color:var(--accent2)">💾</span>
        <div class="card-text">
          <span class="c-label">数据存储</span>
          <span class="c-val" style="color:var(--accent2)">{{ histCount }} 条</span>
          <div class="export-btns">
            <button class="exp-btn" style="background:#2471a3" @click="$emit('save-data')" title="保存当前扫描">保存</button>
            <button class="exp-btn" style="background:#6c3483" @click="$emit('open-history')" title="历史回放">回放</button>
            <button class="exp-btn" style="background:#1e8449" @click="$emit('export-csv')" title="导出CSV">CSV</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 报告导出 -->
    <div class="card">
      <div class="card-top" style="background:#e67e22"></div>
      <div class="card-content">
        <span class="card-icon" style="color:#e67e22">📄</span>
        <div class="card-text">
          <span class="c-label">报告导出</span>
          <span class="c-sub">一键生成检测报告</span>
          <div class="export-btns">
            <button class="exp-btn" style="background:#c0392b" @click="$emit('export-report-html')" title="导出HTML可打印PDF">PDF</button>
            <button class="exp-btn" style="background:#1e8449" @click="$emit('export-excel')" title="导出Excel">Excel</button>
            <button class="exp-btn" style="background:#1a6ea5" @click="$emit('export-json')">JSON</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  peakVal:    { type: Number, default: 0 },
  peakX:      { type: Number, default: 0 },
  scanMm:     { type: Number, default: 0 },
  scanTotal:  { type: Number, default: 200 },
  dataRate:   { type: Number, default: 2.45 },
  alarmBlink: { type: Boolean, default: false },
  peakCount:  { type: Number, default: 0 },
  snr:        { type: Number, default: 0 },
  histCount:  { type: Number, default: 0 },
})

defineEmits(['save-data', 'open-history', 'export-csv', 'export-report-html', 'export-excel', 'export-json'])

const pct = computed(() => Math.min(100, ((props.scanMm / (props.scanTotal || 1)) * 100)).toFixed(1))
</script>

<style scoped>
.footer-inner {
  display: flex; align-items: stretch;
  height: 100%; padding: 4px 6px; gap: 5px;
}

.card {
  flex: 1; min-width: 0;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 3px; overflow: hidden;
  display: flex; flex-direction: column;
}
.card-top { height: 2px; flex-shrink: 0; }
.card-content {
  display: flex; align-items: center; gap: 7px;
  padding: 3px 8px; flex: 1; min-height: 0;
}
.card-icon { font-size: 18px; flex-shrink: 0; }
.card-text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.c-label   { font-size: 10px; color: var(--dim); white-space: nowrap; }
.c-val     { font-size: 16px; font-weight: 700; line-height: 1.2; font-family: 'Consolas',monospace; }
.c-sub     { font-size: 10px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.prog-bg   { height: 5px; background: var(--border); border-radius: 3px; margin-top: 2px; }
.prog-fill { height: 100%; background: var(--green); border-radius: 3px; transition: width .5s linear; }

.export-btns { display: flex; gap: 3px; margin-top: 3px; }
.exp-btn {
  flex: 1; padding: 2px 0; border: none; border-radius: 2px;
  color: white; font-size: 10px; font-weight: 700;
  cursor: pointer; transition: opacity .15s; white-space: nowrap;
}
.exp-btn:hover { opacity: .8; }
</style>
