<!-- 中栏：实时漏磁信号曲线（ECharts）带滚动/固定模式、滤波、特征标注 -->
<template>
  <PanelWrap title="📈  实时漏磁信号曲线" style="flex:50 1 0">
    <template #header-right>
      <div class="ctrl-bar">
        <button :class="['ctrl-btn', { active: scrollMode }]" @click="scrollMode=!scrollMode">
          {{ scrollMode ? '🔄 滚动' : '📌 固定' }}
        </button>
        <span class="info-badge">峰值: <b>{{ peakInfo }}</b> mT @ {{ peakPosInfo }} mm</span>
        <button class="ctrl-btn export-btn" @click="exportImg" title="导出图片">💾</button>
      </div>
    </template>
    <div ref="chartEl" style="width:100%;height:100%;"></div>
  </PanelWrap>
</template>

<script setup>
import { ref, watch, computed, onMounted, onUnmounted } from 'vue'
import * as echarts from 'echarts'
import PanelWrap from './PanelWrap.vue'
import { exportChartImage } from '../dataManager.js'

const props = defineProps({
  Bx: Array, By: Array, Bm: Array, X: Array,
  BxFiltered: Array, ByFiltered: Array, BmFiltered: Array,
  activeChannel: String,
  defects: Array,
  peaks: Array,
})
const emit = defineEmits(['update:chart'])

const chartEl  = ref(null)
const scrollMode = ref(false)
let chart = null
let windowStart = 0  // 滚动窗口起始索引
const WINDOW_SIZE = 200  // 滚动模式下的点数

// 峰值标注
const peakInfo = computed(() => {
  if (!props.peaks || props.peaks.length === 0) return '--'
  return Math.max(...props.peaks.map(p => p.val)).toFixed(2)
})
const peakPosInfo = computed(() => {
  if (!props.peaks || props.peaks.length === 0) return '--'
  const p = props.peaks.reduce((a, b) => a.val > b.val ? a : b)
  return p.x?.toFixed(1) || '--'
})

function getDisplayData() {
  const bx  = props.BxFiltered || props.Bx || []
  const by  = props.ByFiltered || props.By || []
  const bm  = props.BmFiltered || props.Bm || []
  const xs  = props.X || []
  if (scrollMode.value) {
    const end = Math.min(windowStart + WINDOW_SIZE, xs.length)
    return {
      xData: xs.slice(windowStart, end).map(v => +v.toFixed(1)),
      bxData: bx.slice(windowStart, end),
      byData: by.slice(windowStart, end),
      bmData: bm.slice(windowStart, end),
    }
  }
  return {
    xData: xs.map(v => +v.toFixed(1)),
    bxData: bx,
    byData: by,
    bmData: bm,
  }
}

function buildPeakMarkPoints(peaks) {
  if (!peaks || peaks.length === 0) return []
  return peaks.map(p => ({
    coord: [+p.x.toFixed(1), +p.val.toFixed(3)],
    symbol: 'pin',
    symbolSize: 14,
    itemStyle: { color: '#ff3a3a' },
    label: { show: true, formatter: `${p.val.toFixed(1)}`, fontSize: 9, color: '#ff3a3a', position: 'top' },
  }))
}

function buildOption(d) {
  const defects = props.defects || []
  const markLines = defects.map(def => ({
    xAxis: def.pos,
    label: {
      formatter: def.label,
      color: def.label.includes('最大') ? '#ff3a3a' : '#ffc107',
      fontSize: 9,
    },
    lineStyle: {
      color: def.label.includes('最大') ? '#ff3a3a' : '#ffc107',
      type: 'dashed', width: 1,
    },
  }))

  return {
    animation: false,
    backgroundColor: 'transparent',
    grid: { left: 54, right: 18, top: 30, bottom: 36 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#0c1d35', borderColor: '#254f8a',
      textStyle: { color: '#d0e4f8', fontSize: 11 },
      formatter: params => {
        let s = `X: ${params[0].axisValue} mm<br/>`
        params.forEach(p => { s += `${p.marker}${p.seriesName}: <b>${Number(p.value).toFixed(3)} mT</b><br/>` })
        return s
      }
    },
    legend: {
      top: 3, right: 8,
      textStyle: { color: '#d0e4f8', fontSize: 10 },
      inactiveColor: '#254f8a',
    },
    dataZoom: [
      { type: 'inside', filterMode: 'filter' },
      { type: 'slider', height: 12, bottom: 2, textStyle: { color: '#6b8fba', fontSize: 9 }, handleStyle: { color: '#254f8a' }, fillerColor: 'rgba(0,212,255,.08)', borderColor: '#1b3d6f' },
    ],
    xAxis: {
      type: 'category', data: d.xData,
      axisLine:  { lineStyle: { color: '#1b3d6f' } },
      axisLabel: { color: '#6b8fba', fontSize: 10, interval: 'auto' },
      axisTick:  { lineStyle: { color: '#1b3d6f' } },
      name: '位置 (mm)', nameLocation: 'end',
      nameTextStyle: { color: '#6b8fba', fontSize: 10 },
    },
    yAxis: {
      type: 'value', min: -30, max: 36,
      axisLine:  { lineStyle: { color: '#1b3d6f' } },
      axisLabel: { color: '#6b8fba', fontSize: 10 },
      splitLine: { lineStyle: { color: '#1b3d6f', type: 'dashed' } },
      name: 'B (mT)', nameTextStyle: { color: '#6b8fba', fontSize: 10 },
    },
    series: [
      {
        name: 'Bx', type: 'line', data: d.bxData.map(v => +v.toFixed(3)),
        symbol: 'none', lineStyle: { color: '#00d4ff', width: 1.4 },
        areaStyle: { color: new echarts.graphic.LinearGradient(0,0,0,1,
          [{offset:0,color:'rgba(0,212,255,.14)'},{offset:1,color:'rgba(0,212,255,0)'}])},
        markLine: {
          silent: true, symbol: ['none','none'], data: markLines,
          label: { show: true }, lineStyle: {},
        },
        markPoint: { data: buildPeakMarkPoints(props.peaks?.filter(p => props.activeChannel === 'Bx') || []) },
      },
      {
        name: 'By', type: 'line', data: d.byData.map(v => +v.toFixed(3)),
        symbol: 'none', lineStyle: { color: '#ffd700', width: 1.3 },
      },
      {
        name: '|B|', type: 'line', data: d.bmData.map(v => +v.toFixed(3)),
        symbol: 'none', lineStyle: { color: '#ffffff', width: 2 },
        areaStyle: { color: new echarts.graphic.LinearGradient(0,0,0,1,
          [{offset:0,color:'rgba(255,255,255,.07)'},{offset:1,color:'rgba(255,255,255,0)'}])},
        markPoint: { data: buildPeakMarkPoints(props.peaks || []) },
      },
    ],
  }
}

function redraw() {
  if (!chart) return
  const d = getDisplayData()
  chart.setOption(buildOption(d), { replaceMerge: ['series'] })
}

function exportImg() {
  exportChartImage(chart, 'mfl_signal.png')
}

onMounted(() => {
  // 确保容器有尺寸后再初始化 ECharts（避免 flex 布局下 DOM 未就绪）
  if (!chartEl.value || chartEl.value.clientWidth === 0 || chartEl.value.clientHeight === 0) {
    setTimeout(() => {
      if (!chartEl.value || chartEl.value.clientWidth === 0) return
      _initChart()
    }, 200)
    return
  }
  _initChart()
})

function _initChart() {
  chart = echarts.init(chartEl.value, null, { renderer: 'canvas' })
  emit('update:chart', chart)
  redraw()
  const ro = new ResizeObserver(() => chart?.resize())
  ro.observe(chartEl.value)
}

watch(() => [props.Bx, props.BxFiltered, props.peaks, props.activeChannel, scrollMode.value], () => {
  if (scrollMode.value && props.X) {
    windowStart = Math.max(0, (props.X.length || 0) - WINDOW_SIZE)
  }
  redraw()
})

onUnmounted(() => { chart?.dispose() })
</script>

<style scoped>
.ctrl-bar { display: flex; align-items: center; gap: 6px; padding-right: 6px; }
.ctrl-btn {
  font-size: 10px; padding: 2px 7px; border-radius: 3px; cursor: pointer;
  background: var(--panel2); border: 1px solid var(--border2); color: var(--dim); transition: all .15s;
}
.ctrl-btn.active { background: rgba(0,212,255,.15); border-color: var(--accent); color: var(--accent); }
.ctrl-btn:hover  { border-color: var(--accent2); color: var(--accent2); }
.ctrl-btn.export-btn { padding: 2px 5px; }
.info-badge { font-size: 10px; color: var(--dim); white-space: nowrap; }
.info-badge b { color: var(--accent2); }
</style>
