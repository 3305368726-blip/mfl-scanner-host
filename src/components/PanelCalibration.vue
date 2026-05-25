<!-- 标定与反演 + 数字仪表盘 -->
<template>
  <PanelWrap title="📐  标定 · 反演 · 仪表盘" style="flex:33 1 0">
    <div class="cal-root">
      <!-- 数字仪表盘 -->
      <div class="gauge-row">
        <div class="gauge-card" v-for="g in gauges" :key="g.label">
          <span class="g-label">{{ g.label }}</span>
          <span class="g-val" :style="`color:${g.color}`">{{ g.val }}</span>
          <span class="g-unit">{{ g.unit }}</span>
        </div>
      </div>
      <div class="sep"></div>

      <!-- 标定曲线 -->
      <div class="cal-body">
        <div ref="chartEl" class="cal-chart"></div>
        <div class="cal-info">
          <div class="depth-label">当前估算深度</div>
          <div class="depth-val">
            <span class="depth-num" :style="`color:${depthColor}`">{{ estDepth }}</span>
            <span class="depth-unit"> mm</span>
          </div>
          <div class="sep"></div>
          <div class="cal-list">
            <div class="ci" v-for="[k,v] in calInfo" :key="k">
              <span class="ci-key">{{ k }}</span>
              <span class="ci-val">{{ v }}</span>
            </div>
          </div>
          <div class="sep"></div>
          <!-- 历史记录按钮 -->
          <button class="hist-btn" @click="$emit('open-history')">📋 历史记录</button>
          <button class="hist-btn save" @click="$emit('save-record')">💾 保存当前</button>
        </div>
      </div>
    </div>
  </PanelWrap>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import * as echarts from 'echarts'
import PanelWrap from './PanelWrap.vue'
import { calibrationData } from '../mflSim.js'

const props = defineProps({
  peakVal:  { type: Number, default: 18.72 },
  scanMm:   { type: Number, default: 0 },
  scanTotal:{ type: Number, default: 200 },
  liftoff:  { type: Number, default: 1.0 },
})
defineEmits(['open-history', 'save-record'])

const chartEl = ref(null)
let chart = null

// 数字仪表盘
const gauges = computed(() => [
  { label: '当前峰值', val: (props.peakVal || 0).toFixed(2), unit: 'mT', color: 'var(--accent)' },
  { label: '提离距离', val: (props.liftoff || 1).toFixed(2), unit: 'mm', color: 'var(--accent2)' },
  { label: '扫描进度', val: `${((props.scanMm / (props.scanTotal || 1)) * 100).toFixed(1)}`, unit: '%', color: 'var(--green)' },
])

// 估算深度
const estDepth = computed(() => {
  const d = -Math.log((props.peakVal || 1) / 41.23) / 0.62
  return Math.max(0, d).toFixed(2)
})
const depthColor = computed(() => +estDepth.value > 2 ? 'var(--red)' : 'var(--accent)')

const calInfo = [
  ['拟合公式',  'y = 41.23·e⁻⁰·⁶²ˣ'],
  ['拟合优度 (R²)', '0.982'],
  ['反演方法',   '指数衰减模型'],
  ['标定更新',   new Date().toLocaleDateString('zh-CN')],
]

const { depths, Bvals, fd, fB } = calibrationData()

const option = {
  animation: false, backgroundColor: 'transparent',
  grid: { left: 44, right: 8, top: 22, bottom: 28 },
  tooltip: {
    trigger: 'item', backgroundColor: '#0c1d35', borderColor: '#254f8a',
    textStyle: { color: '#d0e4f8', fontSize: 10 },
    formatter: p => `深度: ${p.value[0]} mm<br/>|B|: <b>${p.value[1]} mT</b>`,
  },
  xAxis: {
    type: 'value', min: 0, max: 6.5,
    axisLabel: { color: '#6b8fba', fontSize: 9 },
    axisLine:  { lineStyle: { color: '#1b3d6f' } },
    splitLine: { lineStyle: { color: '#1b3d6f', type: 'dashed' } },
    name: '深度 (mm)', nameTextStyle: { color: '#6b8fba', fontSize: 9 }, nameLocation: 'end',
  },
  yAxis: {
    type: 'value',
    axisLabel: { color: '#6b8fba', fontSize: 9 },
    splitLine: { lineStyle: { color: '#1b3d6f', type: 'dashed' } },
    name: '|B| (mT)', nameTextStyle: { color: '#6b8fba', fontSize: 9 },
  },
  legend: { top: 2, right: 4, textStyle: { color: '#d0e4f8', fontSize: 9 } },
  graphic: [{
    type: 'text', left: '38%', top: '28%',
    style: {
      text: 'y = 41.23·e⁻⁰·⁶²ˣ\nR² = 0.982',
      fill: '#d0e4f8', fontSize: 9,
      backgroundColor: '#0f2244',
      borderColor: '#254f8a', borderWidth: 1, borderRadius: 4,
      padding: [3, 6],
    },
  }],
  series: [
    {
      name: '实验数据', type: 'scatter',
      data: depths.map((d, i) => [d, Bvals[i]]),
      symbolSize: 5, itemStyle: { color: '#00d4ff', borderColor: '#0099cc', borderWidth: 0.5 },
    },
    {
      name: '拟合曲线', type: 'line',
      data: fd.map((d, i) => [d, fB[i]]),
      symbol: 'none', lineStyle: { color: '#ff3a3a', type: 'dashed', width: 1.8 },
    },
  ],
}

onMounted(() => {
  chart = echarts.init(chartEl.value, null, { renderer: 'canvas' })
  chart.setOption(option)
  const ro = new ResizeObserver(() => chart?.resize())
  ro.observe(chartEl.value)
})
onUnmounted(() => { chart?.dispose() })
</script>

<style scoped>
.cal-root { display: flex; flex-direction: column; height: 100%; overflow: hidden; }

/* 数字仪表盘 */
.gauge-row { display: flex; gap: 4px; padding: 6px 8px 4px; flex-shrink: 0; }
.gauge-card {
  flex: 1; background: var(--panel2); border: 1px solid var(--border);
  border-radius: 4px; display: flex; flex-direction: column; align-items: center;
  padding: 4px 2px; gap: 1px;
}
.g-label { font-size: 9px; color: var(--dim); }
.g-val   { font-size: 18px; font-weight: 700; font-family: 'Consolas', monospace; line-height: 1.1; }
.g-unit  { font-size: 9px; color: var(--dim); }

.sep { height: 1px; background: var(--border); flex-shrink: 0; margin: 0 8px; }

.cal-body  { display: flex; flex: 1; min-height: 0; overflow: hidden; }
.cal-chart { flex: 62 1 0; min-width: 0; }
.cal-info  {
  flex: 38 1 0; min-width: 0;
  display: flex; flex-direction: column;
  padding: 6px 8px 6px 2px;
  gap: 3px; overflow-y: auto;
}
.cal-info::-webkit-scrollbar { width: 2px; }
.depth-label { font-size: 10px; color: var(--dim); }
.depth-val   { display: flex; align-items: baseline; }
.depth-num   { font-size: 26px; font-weight: 700; line-height: 1.1; transition: color .3s; }
.depth-unit  { font-size: 12px; color: var(--accent2); }
.cal-list    { display: flex; flex-direction: column; gap: 3px; }
.ci          { display: flex; flex-direction: column; }
.ci-key      { font-size: 10px; color: var(--dim); }
.ci-val      { font-size: 10px; font-weight: 700; color: var(--accent2); font-family: 'Consolas', monospace; }
.hist-btn {
  padding: 4px 0; background: rgba(0,212,255,.08); border: 1px solid var(--border2);
  color: var(--dim); border-radius: 3px; font-size: 10px; cursor: pointer; transition: all .15s;
}
.hist-btn:hover { border-color: var(--accent); color: var(--accent); }
.hist-btn.save  { background: rgba(0,255,136,.08); border-color: rgba(0,255,136,.3); }
.hist-btn.save:hover { border-color: var(--green); color: var(--green); }
</style>
