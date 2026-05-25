<!-- 热力图 + 图片导出 -->
<template>
  <PanelWrap title="🌡  二维漏磁热力图" style="flex:50 1 0">
    <template #header-right>
      <div class="hm-ctrl">
        <span style="font-size:11px;color:var(--accent2);">{{ rangeLabel }}</span>
        <button class="ctrl-btn" @click="exportImg" title="导出图片">💾</button>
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
  heatData: Object,
  scanRange: { type: String, default: '200 mm × 80 mm' },
})

const rangeLabel = computed(() => props.scanRange || '200 mm × 80 mm')

const chartEl = ref(null)
let chart = null

const MFL_COLORS = [
  [0,    '#0d00ff'], [0.15, '#0055cc'], [0.30, '#006699'],
  [0.45, '#004422'], [0.50, '#020d18'], [0.58, '#3b0000'],
  [0.72, '#cc1100'], [0.86, '#ff5500'], [1.0,  '#ffe000'],
]

function buildOption({ rows, cols, data }) {
  // 找最大点用于标注
  let maxVal = -Infinity, maxC = 0, maxR = 0
  for (const [c, r, v] of data) { if (v > maxVal) { maxVal = v; maxC = c; maxR = r } }

  return {
    animation: false,
    backgroundColor: 'transparent',
    grid: { left: 46, right: 80, top: 28, bottom: 34 },
    tooltip: {
      trigger: 'item',
      backgroundColor: '#0c1d35', borderColor: '#254f8a',
      textStyle: { color: '#d0e4f8', fontSize: 11 },
      formatter: p => `X: ${(p.value[0]/cols*200).toFixed(1)} mm &nbsp; Y: ${(p.value[1]/rows*80).toFixed(1)} mm<br/>|B|: <b>${p.value[2]} mT</b>`,
    },
    xAxis: {
      type: 'category',
      data: Array.from({length: cols}, (_, i) => i),
      axisLabel: { interval: Math.floor(cols/5)-1, formatter: v => (v/cols*200).toFixed(0), color: '#6b8fba', fontSize: 10 },
      splitLine: { show: false },
      axisLine: { lineStyle: { color: '#1b3d6f' } },
      name: 'X (mm)', nameTextStyle: { color: '#6b8fba', fontSize: 10 }, nameLocation: 'end',
    },
    yAxis: {
      type: 'category',
      data: Array.from({length: rows}, (_, i) => i),
      axisLabel: { interval: Math.floor(rows/4)-1, formatter: v => (v/rows*80).toFixed(0), color: '#6b8fba', fontSize: 10 },
      splitLine: { show: false },
      axisLine: { lineStyle: { color: '#1b3d6f' } },
      name: 'Y (mm)', nameTextStyle: { color: '#6b8fba', fontSize: 10 },
    },
    visualMap: {
      min: -2, max: 23,
      calculable: true,
      orient: 'vertical', right: 4, top: 'middle',
      textStyle: { color: '#6b8fba', fontSize: 10 },
      inRange: { color: MFL_COLORS.map(c => c[1]) },
      itemWidth: 14, itemHeight: 100,
    },
    series: [
      {
        type: 'heatmap',
        data,
        emphasis: { itemStyle: { borderColor: '#fff', borderWidth: 1 } },
        progressive: 400,
        animation: false,
      },
      {
        type: 'effectScatter',
        coordinateSystem: 'cartesian2d',
        data: [[maxC, maxR]],
        symbolSize: 12,
        showEffectOn: 'render',
        rippleEffect: { brushType: 'stroke', color: '#ff3a3a', scale: 3 },
        itemStyle: { color: '#ff3a3a' },
        label: {
          show: true, position: 'top',
          formatter: `最大异常 ${maxVal.toFixed(1)}mT`,
          color: '#ff3a3a', fontSize: 9,
          backgroundColor: 'rgba(7,17,31,.85)',
          borderColor: '#ff3a3a', borderWidth: 1,
          borderRadius: 3, padding: [2,5],
        },
        zlevel: 2,
      },
    ],
  }
}

function exportImg() {
  exportChartImage(chart, 'mfl_heatmap.png')
}

onMounted(() => {
  if (!chartEl.value || chartEl.value.clientWidth === 0 || chartEl.value.clientHeight === 0) {
    setTimeout(() => {
      if (!chartEl.value || chartEl.value.clientWidth === 0) return
      chart = echarts.init(chartEl.value, null, { renderer: 'canvas' })
      if (props.heatData) chart.setOption(buildOption(props.heatData))
      const ro = new ResizeObserver(() => chart?.resize())
      ro.observe(chartEl.value)
    }, 200)
    return
  }
  chart = echarts.init(chartEl.value, null, { renderer: 'canvas' })
  if (props.heatData) chart.setOption(buildOption(props.heatData))
  const ro = new ResizeObserver(() => chart?.resize())
  ro.observe(chartEl.value)
})

watch(() => props.heatData, d => {
  if (d && chart) chart.setOption(buildOption(d))
})

onUnmounted(() => { chart?.dispose() })
</script>

<style scoped>
.hm-ctrl { display: flex; align-items: center; gap: 8px; padding-right: 6px; }
.ctrl-btn {
  font-size: 10px; padding: 2px 5px; border-radius: 3px; cursor: pointer;
  background: var(--panel2); border: 1px solid var(--border2); color: var(--dim); transition: all .15s;
}
.ctrl-btn:hover { border-color: var(--accent); color: var(--accent); }
</style>
