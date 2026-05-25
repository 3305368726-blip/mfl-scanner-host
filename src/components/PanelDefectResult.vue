<!-- 缺陷识别结果 + 特征提取 + 反演 + 方向性 -->
<template>
  <PanelWrap title="🔍  缺陷识别与参数反演" style="flex:34 1 0">
    <div class="dr-body">
      <!-- 缺陷总数 + 状态徽章 -->
      <div class="dr-top">
        <div class="defect-count">
          <span class="count-label">检出缺陷</span>
          <span class="count-num" :style="`color:${peakCount > 0 ? 'var(--red)' : 'var(--green)'}`">{{ peakCount }}</span>
        </div>
        <div class="badge-group">
          <span v-if="peakCount > 0" class="badge red">⚠ 明显缺陷</span>
          <span v-else class="badge green">✓ 无明显缺陷</span>
          <span class="badge yellow">{{ dirAnalysis.direction }}</span>
        </div>
      </div>
      <div class="sep"></div>

      <!-- 特征提取指标 -->
      <div class="sec-title">特征提取</div>
      <div class="metrics-grid">
        <div class="metric" v-for="[k,v,c] in featureMetrics" :key="k">
          <span class="m-key">{{ k }}</span>
          <span class="m-val" :style="c ? `color:${c}` : ''">{{ v }}</span>
        </div>
      </div>
      <div class="sep"></div>

      <!-- 缺陷反演 -->
      <div class="sec-title">参数反演（标定曲线）</div>
      <div class="metrics-grid">
        <div class="metric" v-for="[k,v,c] in inversionMetrics" :key="k">
          <span class="m-key">{{ k }}</span>
          <span class="m-val" :style="c ? `color:${c}` : ''">{{ v }}</span>
        </div>
      </div>
      <div class="sep"></div>

      <!-- 方向性分析 -->
      <div class="sec-title">方向性分析</div>
      <div class="dir-row">
        <div class="dir-bar-wrap">
          <div class="dir-bar-label">Bx峰</div>
          <div class="dir-bar-bg">
            <div class="dir-bar-fill bx" :style="`width:${bxBarPct}%`"></div>
          </div>
          <span class="dir-bar-val">{{ dirAnalysis.bxPeak.toFixed(2) }}</span>
        </div>
        <div class="dir-bar-wrap">
          <div class="dir-bar-label">By峰</div>
          <div class="dir-bar-bg">
            <div class="dir-bar-fill by" :style="`width:${byBarPct}%`"></div>
          </div>
          <span class="dir-bar-val">{{ dirAnalysis.byPeak.toFixed(2) }}</span>
        </div>
        <div class="dir-ratio">比值 Bx/By = <b>{{ dirAnalysis.ratio.toFixed(2) }}</b></div>
      </div>

      <!-- 检出缺陷列表 -->
      <div class="sep"></div>
      <div class="sec-title">检出峰值列表</div>
      <div class="peak-list">
        <div class="peak-row" v-for="(p, i) in (peaks || []).slice(0,4)" :key="i">
          <span class="pk-idx">#{{ i+1 }}</span>
          <span class="pk-x">X={{ p.x?.toFixed(1) }} mm</span>
          <span class="pk-val" :style="p.val > 15 ? 'color:var(--red)' : 'color:var(--accent2)'">{{ p.val?.toFixed(2) }} mT</span>
        </div>
        <div class="peak-row empty" v-if="!peaks || peaks.length === 0">
          <span class="pk-x">未检出峰值</span>
        </div>
      </div>
    </div>
  </PanelWrap>
</template>

<script setup>
import { computed } from 'vue'
import PanelWrap from './PanelWrap.vue'
import { invertDepth, invertWidth, directionalAnalysis } from '../mflSim.js'

const props = defineProps({
  peakVal: Number,
  ppv: Number,
  snr: Number,
  fwhm: Number,
  peakX: Number,
  peaks: Array,
  Bx: Array,
  By: Array,
  liftoff: { type: Number, default: 1.0 },
})

const peakCount = computed(() => props.peaks?.length || 0)

const estDepth = computed(() => invertDepth(props.peakVal || 0))
const estWidth = computed(() => invertWidth(props.fwhm || 0, props.liftoff))

const featureMetrics = computed(() => [
  ['最大峰值 |B|max',  `${(props.peakVal ?? 0).toFixed(3)} mT`,    null],
  ['峰峰值 (P-P)',      `${(props.ppv ?? 0).toFixed(3)} mT`,        null],
  ['信噪比 (SNR)',      `${(props.snr ?? 0).toFixed(1)} dB`,         null],
  ['半峰宽 (FWHM)',     `${(props.fwhm ?? 0).toFixed(2)} mm`,        null],
  ['峰值位置 X',        `${(props.peakX ?? 0).toFixed(1)} mm`,       null],
  ['检出数量',          `${peakCount.value} 个`,  peakCount.value > 0 ? 'var(--red)' : null],
])

const inversionMetrics = computed(() => [
  ['估计裂纹深度',    `${estDepth.value} mm`,    estDepth.value > 2 ? 'var(--red)' : null],
  ['估计裂纹宽度',    `${estWidth.value} mm`,     null],
  ['反演模型',        'y=Ae⁻ᵏˣ',                null],
  ['拟合优度 R²',     '0.982',                   null],
])

const dirAnalysis = computed(() => {
  const bx = props.Bx || []
  const by = props.By || []
  return directionalAnalysis(bx, by)
})

const bxMax = computed(() => Math.max(dirAnalysis.value.bxPeak, dirAnalysis.value.byPeak, 1))
const bxBarPct = computed(() => Math.min(100, (dirAnalysis.value.bxPeak / bxMax.value) * 100))
const byBarPct = computed(() => Math.min(100, (dirAnalysis.value.byPeak / bxMax.value) * 100))
</script>

<style scoped>
.dr-body  { padding: 8px; display: flex; flex-direction: column; gap: 4px; height: 100%; overflow-y: auto; }
.dr-body::-webkit-scrollbar { width: 3px; }
.dr-body::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 3px; }

.dr-top   { display: flex; align-items: flex-start; gap: 10px; flex-shrink: 0; }
.defect-count { display: flex; flex-direction: column; }
.count-label  { font-size: 11px; color: var(--dim); }
.count-num    { font-size: 38px; font-weight: 700; line-height: 1.1; }

.badge-group { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
.badge { font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 3px; }
.badge.red    { background: rgba(255,58,58,.2);  color: var(--red);    border: 1px solid var(--red); }
.badge.green  { background: rgba(0,255,136,.15); color: var(--green);  border: 1px solid var(--green); }
.badge.yellow { background: rgba(255,193,7,.15); color: var(--yellow); border: 1px solid var(--yellow); font-size: 9px; }

.sep { height: 1px; background: var(--border); flex-shrink: 0; }

.sec-title { font-size: 10px; color: var(--dim); font-weight: 700; letter-spacing: .5px; margin-bottom: 2px; flex-shrink: 0; }

.metrics-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; flex-shrink: 0; }
.metric  { display: flex; flex-direction: column; }
.m-key   { font-size: 10px; color: var(--dim); }
.m-val   { font-size: 12px; font-weight: 700; color: var(--accent2); font-family: 'Consolas', monospace; }

/* 方向性分析 */
.dir-row { display: flex; flex-direction: column; gap: 3px; flex-shrink: 0; }
.dir-bar-wrap { display: flex; align-items: center; gap: 5px; }
.dir-bar-label { font-size: 10px; color: var(--dim); width: 24px; flex-shrink: 0; }
.dir-bar-bg { flex: 1; height: 8px; background: var(--border); border-radius: 4px; overflow: hidden; }
.dir-bar-fill { height: 100%; border-radius: 4px; transition: width .4s; }
.dir-bar-fill.bx { background: var(--accent); }
.dir-bar-fill.by { background: var(--yellow); }
.dir-bar-val { font-size: 10px; color: var(--accent2); font-family: monospace; width: 34px; text-align: right; flex-shrink: 0; }
.dir-ratio { font-size: 10px; color: var(--dim); text-align: center; }
.dir-ratio b { color: var(--white); }

/* 峰值列表 */
.peak-list { display: flex; flex-direction: column; gap: 2px; flex-shrink: 0; }
.peak-row  { display: flex; align-items: center; gap: 6px; background: var(--panel2); border-radius: 3px; padding: 2px 6px; }
.peak-row.empty { justify-content: center; }
.pk-idx  { font-size: 10px; color: var(--dim); width: 18px; flex-shrink: 0; }
.pk-x    { font-size: 10px; color: var(--dim); flex: 1; }
.pk-val  { font-size: 11px; font-weight: 700; font-family: 'Consolas', monospace; }
</style>
