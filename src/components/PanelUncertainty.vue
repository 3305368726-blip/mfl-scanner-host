<!-- 灵敏度与不确定度分析（重写：三标签页） -->
<template>
  <PanelWrap title="📊  灵敏度 &amp; 不确定度分析" style="flex:33 1 0">
    <div class="unc-root">
      <!-- 标签切换 -->
      <div class="tabs">
        <span v-for="t in TABS" :key="t.id"
          :class="['tab', { active: activeTab === t.id }]"
          @click="activeTab = t.id"
        >{{ t.label }}</span>
      </div>

      <!-- 重复性测试 -->
      <template v-if="activeTab === 'repeat'">
        <div class="unc-body">
          <div ref="repeatChartEl" class="unc-chart"></div>
          <div class="unc-list">
            <div class="u-item" v-for="[k,v,c] in uncMetrics" :key="k">
              <span class="u-key">{{ k }}</span>
              <span class="u-val" :style="c ? `color:${c}` : ''">{{ v }}</span>
            </div>
          </div>
        </div>
      </template>

      <!-- 分辨率测试 -->
      <template v-if="activeTab === 'resolution'">
        <div class="unc-body">
          <div ref="resChartEl" class="unc-chart"></div>
          <div class="unc-list">
            <div class="u-item" v-for="[k,v] in resMetrics" :key="k">
              <span class="u-key">{{ k }}</span>
              <span class="u-val">{{ v }}</span>
            </div>
          </div>
        </div>
      </template>

      <!-- 误差源分析 -->
      <template v-if="activeTab === 'errors'">
        <div class="err-body">
          <div class="param-row" v-for="src in errorSources" :key="src.key">
            <span class="p-label">{{ src.label }} (mm 或 mT)</span>
            <input class="p-input" v-model.number="src.val" type="number" min="0" step="0.01" @input="recompute" />
          </div>
          <div class="sep"></div>
          <div class="u-item" v-for="[k,v,c] in synthMetrics" :key="k">
            <span class="u-key">{{ k }}</span>
            <span class="u-val" :style="c ? `color:${c}` : ''">{{ v }}</span>
          </div>
        </div>
      </template>
    </div>
  </PanelWrap>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import * as echarts from 'echarts'
import PanelWrap from './PanelWrap.vue'
import { calcUncertainty, resolutionAnalysis } from '../mflSim.js'

const props = defineProps({ repeatData: Array, uncertainty: Object })

const TABS = [
  { id: 'repeat',     label: '重复性' },
  { id: 'resolution', label: '分辨率' },
  { id: 'errors',     label: '误差源' },
]
const activeTab = ref('repeat')

// ─── 重复性 ───
const repeatChartEl = ref(null)
let repeatChart = null

const uncResult = computed(() => {
  const data = props.repeatData || []
  return calcUncertainty({ repeatVals: data, liftoffUnc: errorSources[0].val, posUnc: errorSources[1].val, elecUnc: errorSources[2].val })
})

const uncMetrics = computed(() => [
  ['平均值 (x̄)',        `${uncResult.value.mean} mT`,  null],
  ['标准偏差 (s)',        `${uncResult.value.std} mT`,   null],
  ['A类不确定度 (uA)',   `${uncResult.value.uA} mT`,    null],
  ['B类不确定度 (uB)',   `${uncResult.value.uB} mT`,    null],
  ['合成不确定度 (uc)',  `${uncResult.value.uc} mT`,    null],
  ['扩展不确定度 (k=2)', `${uncResult.value.uExp} mT`, 'var(--accent)'],
])

function buildRepeatOption(data) {
  if (!data || data.length === 0) return {}
  const mean = uncResult.value.mean
  const std  = uncResult.value.std
  const xs   = data.map((_, i) => i + 1)
  return {
    animation: false, backgroundColor: 'transparent',
    grid: { left: 44, right: 10, top: 22, bottom: 26 },
    tooltip: { trigger: 'axis', backgroundColor: '#0c1d35', borderColor: '#254f8a', textStyle: { color: '#d0e4f8', fontSize: 10 } },
    xAxis: {
      type: 'category', data: xs,
      axisLabel: { color: '#6b8fba', fontSize: 9 },
      axisLine: { lineStyle: { color: '#1b3d6f' } },
      name: '次数', nameTextStyle: { color: '#6b8fba', fontSize: 9 }, nameLocation: 'end',
    },
    yAxis: {
      type: 'value',
      min: +(mean - 3).toFixed(1), max: +(mean + 3).toFixed(1),
      axisLabel: { color: '#6b8fba', fontSize: 9 },
      splitLine: { lineStyle: { color: '#1b3d6f', type: 'dashed' } },
      name: 'mT', nameTextStyle: { color: '#6b8fba', fontSize: 9 },
    },
    series: [
      {
        name: '±σ 区间', type: 'line', data: xs.map(() => mean + std),
        symbol: 'none', lineStyle: { width: 0 }, areaStyle: { color: 'rgba(0,212,255,.07)' },
        stack: 'band', silent: true, showInLegend: false,
      },
      {
        name: '测量值', type: 'line',
        data: data.map((v, i) => [i+1, +v.toFixed(3)]),
        symbol: 'circle', symbolSize: 5,
        lineStyle: { color: '#00d4ff', width: 1.4 },
        itemStyle: { color: '#00d4ff' },
      },
      {
        name: `均值 ${mean}`, type: 'line',
        data: xs.map(() => mean),
        symbol: 'none', lineStyle: { color: '#ffd700', type: 'dashed', width: 1 },
      },
    ],
    legend: { top: 2, right: 4, textStyle: { color: '#d0e4f8', fontSize: 9 } },
  }
}

// ─── 分辨率 ───
const resChartEl = ref(null)
let resChart = null
const resData = ref(resolutionAnalysis())

const resMetrics = computed(() => [
  ['拟合斜率',       `${resData.value.slope}`],
  ['截距',           `${resData.value.intercept}`],
  ['拟合优度 (R²)',  `${resData.value.r2}`],
  ['检出限 (3σ)',    `${resData.value.detectionLimit} mm`],
])

function buildResOption(d) {
  return {
    animation: false, backgroundColor: 'transparent',
    grid: { left: 44, right: 10, top: 22, bottom: 26 },
    tooltip: { trigger: 'item', backgroundColor: '#0c1d35', borderColor: '#254f8a', textStyle: { color: '#d0e4f8', fontSize: 10 }, formatter: p => `深度: ${p.value[0]} mm<br/>信号: ${p.value[1]} mT` },
    xAxis: { type: 'value', name: '深度(mm)', nameTextStyle: { color: '#6b8fba', fontSize: 9 }, nameLocation: 'end', axisLabel: { color: '#6b8fba', fontSize: 9 }, axisLine: { lineStyle: { color: '#1b3d6f' } }, splitLine: { lineStyle: { color: '#1b3d6f', type: 'dashed' } } },
    yAxis: { type: 'value', name: 'B(mT)', nameTextStyle: { color: '#6b8fba', fontSize: 9 }, axisLabel: { color: '#6b8fba', fontSize: 9 }, splitLine: { lineStyle: { color: '#1b3d6f', type: 'dashed' } } },
    legend: { top: 2, right: 4, textStyle: { color: '#d0e4f8', fontSize: 9 } },
    series: [
      {
        name: '实验点', type: 'scatter',
        data: d.depths.map((dep, i) => [dep, d.signals[i]]),
        symbolSize: 7, itemStyle: { color: '#00d4ff' },
      },
      {
        name: '拟合曲线', type: 'line',
        data: d.depths.map((dep, i) => [dep, d.fittedSignals[i]]),
        symbol: 'none', lineStyle: { color: '#ff3a3a', type: 'dashed', width: 1.8 },
      },
      {
        name: '检出限', type: 'line',
        data: [[d.detectionLimit, 0], [d.detectionLimit, Math.max(...d.signals)]],
        symbol: 'none', lineStyle: { color: '#ffd700', type: 'dashed', width: 1 },
        markPoint: { data: [{ coord: [d.detectionLimit, 1.5], label: { show: true, formatter: `↑${d.detectionLimit}mm`, color: '#ffd700', fontSize: 9 } }] },
      },
    ],
  }
}

// ─── 误差源 ───
const errorSources = reactive([
  { key: 'liftoff', label: '提离距离不确定度', val: 0.05 },
  { key: 'pos',     label: '位置定位不确定度',  val: 0.10 },
  { key: 'elec',    label: '电子噪声不确定度',  val: 0.10 },
])

const synthResult = ref(calcUncertainty({ repeatVals: [], liftoffUnc: 0.05, posUnc: 0.10, elecUnc: 0.10 }))

function recompute() {
  synthResult.value = calcUncertainty({
    repeatVals: props.repeatData || [],
    liftoffUnc: errorSources[0].val,
    posUnc: errorSources[1].val,
    elecUnc: errorSources[2].val,
  })
}

const synthMetrics = computed(() => [
  ['B类不确定度 uB', `${synthResult.value.uB} mT`, null],
  ['合成不确定度 uc', `${synthResult.value.uc} mT`, null],
  ['扩展不确定度 U(k=2)', `${synthResult.value.uExp} mT`, 'var(--accent)'],
])

// ─── 初始化图表 ───
watch(activeTab, async (tab) => {
  await nextTick()
  if (tab === 'repeat' && repeatChartEl.value && !repeatChart) {
    repeatChart = echarts.init(repeatChartEl.value, null, { renderer: 'canvas' })
    repeatChart.setOption(buildRepeatOption(props.repeatData))
    new ResizeObserver(() => repeatChart?.resize()).observe(repeatChartEl.value)
  }
  if (tab === 'resolution' && resChartEl.value && !resChart) {
    resChart = echarts.init(resChartEl.value, null, { renderer: 'canvas' })
    resChart.setOption(buildResOption(resData.value))
    new ResizeObserver(() => resChart?.resize()).observe(resChartEl.value)
  }
})

onMounted(() => {
  if (repeatChartEl.value) {
    repeatChart = echarts.init(repeatChartEl.value, null, { renderer: 'canvas' })
    repeatChart.setOption(buildRepeatOption(props.repeatData))
    new ResizeObserver(() => repeatChart?.resize()).observe(repeatChartEl.value)
  }
})

watch(() => props.repeatData, d => {
  repeatChart?.setOption(buildRepeatOption(d))
})

onUnmounted(() => { repeatChart?.dispose(); resChart?.dispose() })
</script>

<style scoped>
.unc-root { display: flex; flex-direction: column; height: 100%; overflow: hidden; }

.tabs { display: flex; gap: 0; border-bottom: 1px solid var(--border); flex-shrink: 0; }
.tab  {
  flex: 1; text-align: center; padding: 4px 0; font-size: 11px; color: var(--dim);
  cursor: pointer; border-bottom: 2px solid transparent; transition: all .15s;
}
.tab:hover  { color: var(--accent2); }
.tab.active { color: var(--accent); border-bottom-color: var(--accent); }

.unc-body { display: flex; flex: 1; min-height: 0; overflow: hidden; gap: 0; }
.unc-chart { flex: 58 1 0; min-width: 0; }
.unc-list  {
  flex: 42 1 0; min-width: 0;
  display: flex; flex-direction: column; justify-content: space-around;
  padding: 6px 6px 6px 2px; overflow-y: auto;
}
.unc-list::-webkit-scrollbar { width: 2px; }
.u-item { display: flex; flex-direction: column; }
.u-key  { font-size: 10px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.u-val  { font-size: 12px; font-weight: 700; color: var(--accent2); font-family: 'Consolas', monospace; }

.err-body {
  flex: 1; min-height: 0; overflow-y: auto;
  display: flex; flex-direction: column; gap: 4px; padding: 8px 6px;
}
.err-body::-webkit-scrollbar { width: 2px; }
.param-row { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
.p-label   { font-size: 10px; color: var(--dim); flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.p-input   {
  width: 64px; background: var(--panel2);
  border: 1px solid var(--border2); border-radius: 3px;
  color: var(--accent2); padding: 2px 4px; font-size: 11px;
  font-family: 'Consolas', monospace; text-align: right; outline: none;
}
.p-input:focus { border-color: var(--accent); }
.sep { height: 1px; background: var(--border); flex-shrink: 0; }
</style>
