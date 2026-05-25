<template>
  <div class="dashboard">
    <!-- 顶部标题栏 -->
    <header class="header">
      <div class="header-left">
        <span class="logo-icon">⊕</span>
        <div class="header-title-group">
          <span class="header-subtitle">物理学院 · 实验物理创新竞赛</span>
          <span class="header-en">MFL INTELLIGENT DETECTION SYSTEM</span>
        </div>
      </div>
      <div class="header-center">
        <h1>磁探伤智能检测可视化大屏</h1>
        <div class="header-subtitle-bar">MFL Smart Detection Dashboard &nbsp;|&nbsp; v4.0 Full Edition</div>
      </div>
      <div class="header-right">
        <div class="status-pill" :class="device.state.status">
          <span class="dot"></span>
          {{ statusLabel }}
        </div>
        <div class="header-tags">
          <span class="tag" :class="device.state.status === 'connected' ? 'green' : 'dim'">
            {{ device.state.status === 'connected' ? '🖥 设备在线' : '🖥 模拟模式' }}
          </span>
          <span class="tag" :class="filterMode !== 'none' ? 'green' : 'dim'">
            {{ filterMode !== 'none' ? `🔉 ${filterLabel}` : '🔇 未滤波' }}
          </span>
        </div>
        <div class="clock">{{ clock }}</div>
      </div>
    </header>

    <!-- 主体 -->
    <main class="body">
      <!-- 左栏 -->
      <div class="col col-left">
        <PanelScanParams
          :scanMode="scanMode"
          :activeChannel="activeChannel"
          @switch-mode="scanMode = $event"
          @switch-channel="activeChannel = $event"
          @filter-change="filterMode = $event"
          @params-apply="onParamsApply"
          @start-scan="onStartScan"
        />
        <PanelScanControl
          :engine="scanEngine"
          :connected="device.state.status === 'connected'"
        />
        <PanelConnection
          :device="device"
          :dataRate="dataRate"
          :healthRatio="healthRatio"
          :bleSendCommand="device.bleSendCommand"
          :tmrCh1="tmrCh1"
          :tmrCh2="tmrCh2"
          :tmrCh3="tmrCh3"
          @connect-ble="device.connectBLE()"
          @connect-serial="device.connectSerial()"
          @connect-ws="showWsModal = true"
          @disconnect="device.disconnect()"
        />
      </div>

      <!-- 中栏 -->
      <div class="col col-mid">
        <PanelSignalChart
          :Bx="sig.Bx"
          :By="sig.By"
          :Bm="sig.Bm"
          :BxFiltered="sigFiltered.Bx"
          :ByFiltered="sigFiltered.By"
          :BmFiltered="sigFiltered.Bm"
          :X="X"
          :defects="DEFECTS"
          :activeChannel="activeChannel"
          :peaks="peaks"
          @update:chart="signalChart = $event"
        />
        <PanelHeatmap :heatData="heatData" :scanRange="scanRange" />
      </div>

      <!-- 右栏 -->
      <div class="col col-right">
        <PanelDefectResult
          :peakVal="features.max"
          :ppv="features.ppv"
          :snr="features.snr"
          :fwhm="features.fwhm"
          :peakX="features.peakX"
          :peaks="peaks"
          :Bx="sig.Bx"
          :By="sig.By"
          :liftoff="scanParams.liftoff"
        />
        <PanelUncertainty
          :repeatData="repeatData"
          :uncertainty="uncResult"
        />
        <PanelCalibration
          :peakVal="features.max"
          :scanMm="scanMm"
          :scanTotal="scanTotal"
          :liftoff="scanParams.liftoff"
          @open-history="showHistory = true"
          @save-record="doSaveRecord"
        />
      </div>
    </main>

    <!-- 底部状态栏 -->
    <footer class="footer">
      <FooterBar
        :peakVal="features.max || 0"
        :peakX="features.peakX || 0"
        :scanMm="scanMm"
        :scanTotal="scanTotal"
        :dataRate="dataRate"
        :alarmBlink="alarmBlink"
        :peakCount="peaks.length"
        :snr="features.snr || 0"
        :histCount="histCount"
        @save-data="doSaveRecord"
        @open-history="showHistory = true"
        @export-csv="doExportCsv"
        @export-report-html="doExportReport"
        @export-excel="doExportExcel"
        @export-json="doExportJson"
      />
    </footer>

    <!-- WebSocket 连接弹窗 -->
    <div v-if="showWsModal" class="modal-mask" @click.self="showWsModal=false">
      <div class="modal">
        <h3>连接 WebSocket（ESP32/WiFi）</h3>
        <label class="modal-label">WebSocket 地址</label>
        <input v-model="wsUrl" placeholder="ws://192.168.1.20:8080" spellcheck="false" />
        <div class="modal-btns">
          <button class="btn-primary" @click="doConnectWs">连接</button>
          <button class="btn-ghost" @click="showWsModal=false">取消</button>
        </div>
      </div>
    </div>

    <!-- 历史记录弹窗 -->
    <HistoryModal
      v-if="showHistory"
      @close="showHistory = false"
      @load="onLoadRecord"
    />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onUnmounted } from 'vue'
import {
  liveSignal, heatmapData, repeatability, X, DEFECTS,
  lowpassFilter, medianFilter, gaussianSmooth,
  detectPeaks, extractFeatures, calcUncertainty,
} from './mflSim.js'
import { useDevice } from './deviceBridge.js'
import {
  saveRecord, loadRecord, getHistory,
  exportCSV, exportJSON, exportReportHTML, exportExcel,
} from './dataManager.js'

import PanelScanParams   from './components/PanelScanParams.vue'
import PanelScanControl  from './components/PanelScanControl.vue'
import PanelConnection   from './components/PanelConnection.vue'
import PanelSignalChart  from './components/PanelSignalChart.vue'
import PanelHeatmap      from './components/PanelHeatmap.vue'
import PanelDefectResult from './components/PanelDefectResult.vue'
import PanelUncertainty  from './components/PanelUncertainty.vue'
import PanelCalibration  from './components/PanelCalibration.vue'
import FooterBar         from './components/FooterBar.vue'
import HistoryModal      from './components/HistoryModal.vue'
import { useScanEngine } from './core/scanEngine'

// ── 设备接入 ──
const device      = useDevice()
const showWsModal = ref(false)
const wsUrl       = ref('ws://192.168.1.20:8080')

const scanEngine  = useScanEngine()

function doConnectWs() {
  device.connectWebSocket(wsUrl.value)
  showWsModal.value = false
}

const statusLabel = computed(() => ({
  disconnected: '未连接（模拟模式）',
  connecting:   '连接中…',
  connected:    '已连接',
  error:        '连接错误',
})[device.state.status] ?? '模拟模式')

// ── 扫描参数 ──
const scanMode    = ref('线扫')
const activeChannel = ref('|B|')
const filterMode  = ref('lowpass')

const filterLabel = computed(() => ({
  lowpass: '低通滤波', median: '中值滤波', gaussian: '高斯平滑',
})[filterMode.value] || '')

const scanParams  = reactive({
  xStart: 0, xEnd: 200, yStart: 0, yEnd: 80, singlePoint: 100,
  step: 0.5, speed: 20, liftoff: 1.0, gain: 40, filter: 'lowpass', filterWindow: 5,
})

const scanRange = computed(() => {
  if (scanMode.value === '单点') return `单点 X=${scanParams.singlePoint}mm`
  if (scanMode.value === '面扫') return `${scanParams.xEnd - scanParams.xStart}mm × ${scanParams.yEnd - scanParams.yStart}mm`
  return `${scanParams.xEnd - scanParams.xStart}mm × 线扫`
})

function onParamsApply(p) {
  Object.assign(scanParams, p)
  filterMode.value = p.filter
}

// ── 自动扫描启动 ──
function onStartScan(params) {
  // 映射现有模式名称到 ScanMode
  const modeMap = { '单点': 'point', '线扫': 'line', '面扫': 'area' }
  const mode = modeMap[scanMode.value] || 'point'
  scanEngine.start(mode, params, device)
}

// ── 响应式数据 ──
const clock       = ref('')
const sig         = ref(liveSignal(0))
const sigFiltered = ref({ Bx: [], By: [], Bm: [] })
const heatData    = ref(heatmapData())
const repeatData  = ref(repeatability(12))
const peaks       = ref([])
const features    = ref({})
const peakVal     = ref(18.72)
const dataRate    = ref(2.45)
const scanMm      = ref(152)
const scanTotal   = computed(() => scanParams.xEnd - scanParams.xStart || 200)
const healthRatio = ref(1.0)
const alarmBlink  = ref(true)
const showHistory = ref(false)
const histCount   = ref(getHistory().length)
const signalChart = ref(null)

// ── TMR 传感器数据 ──
const tmrCh1 = ref(0)
const tmrCh2 = ref(0)
const tmrCh3 = ref(0)
const tmrConnected = ref(false)  // TMR 特征是否已连接

// 不确定度
const uncResult = computed(() => calcUncertainty({
  repeatVals: repeatData.value,
  liftoffUnc: 0.05, posUnc: 0.1, elecUnc: 0.1,
}))

// ── 滤波处理 ──
function applyFilter(arr) {
  if (!arr || arr.length === 0) return arr
  const w = scanParams.filterWindow || 5
  if (filterMode.value === 'median') return medianFilter(arr, w)
  if (filterMode.value === 'gaussian') return gaussianSmooth(arr, w > 10 ? w : 3)
  if (filterMode.value === 'lowpass') return lowpassFilter(arr, w)
  return arr
}

function updateFiltered(s) {
  sigFiltered.value = {
    Bx: applyFilter(s.Bx),
    By: applyFilter(s.By),
    Bm: applyFilter(s.Bm),
  }
}

// ── 特征提取 ──
function updateFeatures(s) {
  const bmSrc = filterMode.value !== 'none' ? sigFiltered.value.Bm : s.Bm
  const feat  = extractFeatures(bmSrc, X)
  features.value = feat || {}
  peaks.value    = detectPeaks(bmSrc || [], X, 2.0, 15)
}

// ── 动画循环 ──
let phase = 0
let frame = 0
let animTimer = null
let _wasSimulation = true   // 追踪上一次状态

function tick() {
  phase += 0.12
  frame++

  const connected = device.state.status === 'connected'

  // ── 状态切换钩子：模拟→连接 / 连接→模拟 ──
  if (connected && _wasSimulation) {
    // 模拟 → 连接：清除所有模拟残留
    clearSimulationData()
    _wasSimulation = false
  }
  if (!connected && !_wasSimulation) {
    // 连接 → 模拟：重置为安全默认值
    _wasSimulation = true
    phase = 0
    frame = 0
  }

  if (connected) {
    // ═══ 已连接模式：仅处理真实设备数据 ═══
    // 主特征数据（命令确认/状态/MFL）
    if (device.state.lastPacket) {
      const p = device.state.lastPacket
      peakVal.value = +(p.Bm ?? peakVal.value).toFixed(2)
      // 兼容新旧 BLE 状态格式: old=pos, new=x
      if (typeof p.x === 'number') {
        scanMm.value = +p.x.toFixed(1)
      } else if (typeof p.pos === 'number') {
        scanMm.value = +p.pos.toFixed(1)
      }
    }
    // TMR 传感器数据（独立特征，格式: {ch1, ch2, ch3}）
    if (device.state.tmrPacket) {
      const t = device.state.tmrPacket
      tmrCh1.value = t.ch1
      tmrCh2.value = t.ch2
      tmrCh3.value = t.ch3
      tmrConnected.value = true
    } else if (tmrConnected.value) {
      // 上次有 TMR 数据但本次没有 — 保持最后已知值，不归零
    }
    // ── 扫描数据 → 热力图增量更新 ──
    const scanPts = scanEngine.runtime.collectedPoints
    if (scanPts.length > 0) {
      const recent = scanPts.slice(-200) // 最近 200 点（避免性能问题）
      const maxCh = Math.max(
        ...recent.map(p => Math.max(Math.abs(p.ch1), Math.abs(p.ch2), Math.abs(p.ch3))),
        0.01,
      )
      heatData.value = {
        rows: 1,
        cols: recent.length,
        data: recent.map((p, i) => {
          const intensity = +(Math.abs(p.ch1) / maxCh * 10).toFixed(2)
          return [i, 0, intensity]
        }),
      }
      // 扫描中自动推进扫描进度
      const task = scanEngine.runtime.task
      if (task && scanEngine.runtime.currentPointIndex > 0) {
        scanMm.value = +((scanEngine.runtime.currentPointIndex / task.totalPoints) * 200).toFixed(1)
      }
    }
    // 热力图、信号曲线、重复性、特征 — 已连接时均不生成模拟数据
    // 仅当 lastPacket 更新时才刷新相关 UI
  } else {
    // ═══ 模拟模式：生成仿真数据用于演示 ═══
    const s = liveSignal(phase)
    sig.value = s
    updateFiltered(s)
    updateFeatures(s)

    // 热力图每 8 帧更新
    if (frame % 8 === 0) {
      heatData.value = heatmapData()
    }

    // 扫描进度（模拟扫描动画）
    if (scanMm.value < scanTotal.value) {
      scanMm.value = +(Math.min(scanMm.value + 0.25, scanTotal.value)).toFixed(1)
    }

    // 数据速率（模拟抖动）
    if (frame % 4 === 0) {
      dataRate.value = +(2.45 + (Math.random() - 0.5) * 0.16).toFixed(2)
    }

    // 重复性数据更新（每 60 帧）
    if (frame % 60 === 0) {
      repeatData.value = repeatability(12)
    }
  }

  // ── 以下在任何模式下均运行 ──
  // 报警闪烁
  if (frame % 7 === 0) {
    alarmBlink.value = !alarmBlink.value
  }

  animTimer = setTimeout(tick, 110)
}

/**
 * clearSimulationData() — 统一清理模拟态残留数据
 *
 * 在模式从"模拟"切换到"已连接"时必须调用，
 * 防止模拟数值、缓存、特征标记污染真实设备数据。
 */
function clearSimulationData() {
  console.log('[App] 清除模拟残留数据，切换至设备模式')

  // 信号数据：清零（图表将保持空白直到真实数据到达）
  sig.value = { Bx: [], By: [], Bm: [] }
  sigFiltered.value = { Bx: [], By: [], Bm: [] }

  // 特征与峰值：重置
  features.value = {}
  peaks.value = []
  peakVal.value = 0

  // 扫描进度：重置为 0（等待设备上报真实位置）
  scanMm.value = 0

  // 数据速率：清零
  dataRate.value = 0

  // 重复性：清空（等待设备提供真实重复测量数据）
  repeatData.value = []

  // 健康度：初始 0（连接成功后再根据丢包率更新）
  healthRatio.value = 0

  // 热力图：置空（等待设备提供真实扫描数据）
  heatData.value = { rows: 0, cols: 0, data: [] }

  // TMR 传感器：清零
  tmrCh1.value = 0
  tmrCh2.value = 0
  tmrCh3.value = 0
  tmrConnected.value = false

  // 自动扫描引擎：重置（断连时清空扫描状态）
  scanEngine.reset()

  console.log('[App] 模拟数据已清除，等待设备数据…')
}

// ── 时钟 ──
let clockTimer = null
function updateClock() {
  const now = new Date()
  clock.value = now.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).replace(/\//g, '-')
  clockTimer = setTimeout(updateClock, 1000)
}

// ── 数据保存 ──
function doSaveRecord() {
  const feat = features.value
  const estDepth = +(-Math.log(Math.max(0.01, feat.max || 1) / 41.23) / 0.62).toFixed(3)
  const id = saveRecord({
    label: `扫描-${new Date().toLocaleTimeString('zh-CN')}`,
    scanMode: scanMode.value,
    scanRange: scanRange.value,
    peakVal: feat.max || 0,
    ppv: feat.ppv || 0,
    snr: feat.snr || 0,
    fwhm: feat.fwhm || 0,
    estDepth,
    defectCount: peaks.value.length,
    BmData: sigFiltered.value.Bm?.slice(0, 100),
    XData: X.slice(0, 100),
    // 自动扫描数据（如果有）
    scanDataPoints: scanEngine.runtime.collectedPoints.slice(0, 500),
    totalScanPoints: scanEngine.runtime.collectedPoints.length,
  })
  histCount.value = getHistory().length
  if (id) alert(`✅ 已保存！记录ID: ${id.slice(-8)}`)
}

function onLoadRecord(id) {
  const rec = loadRecord(id)
  if (!rec) { alert('加载失败'); return }
  showHistory.value = false
  alert(`已加载记录：${rec.label}\n峰值: ${(rec.peakVal||0).toFixed(2)} mT\n扫描模式: ${rec.scanMode}`)
}

// ── 导出 ──
function doExportCsv() {
  exportCSV(X, sig.value.Bx, sig.value.By, sig.value.Bm)
}

function getReportData() {
  const feat = features.value
  const unc  = uncResult.value
  const estDepth = +(-Math.log(Math.max(0.01, feat.max || 1) / 41.23) / 0.62).toFixed(3)
  const estWidth = +Math.max(0, (feat.fwhm || 0) - 2 * scanParams.liftoff).toFixed(2)
  return {
    timestamp: new Date().toLocaleString('zh-CN'),
    scanMode: scanMode.value,
    scanRange: scanRange.value,
    stepSize: scanParams.step,
    speed: scanParams.speed,
    channel: activeChannel.value,
    gain: scanParams.gain,
    liftoff: scanParams.liftoff,
    peakVal: feat.max || 0,
    ppv: feat.ppv || 0,
    snr: feat.snr || 0,
    fwhm: feat.fwhm || 0,
    peakX: feat.peakX || 0,
    estDepth, estWidth,
    direction: '斜向裂纹（约45°）',
    defects: peaks.value,
    mean: unc.mean,
    std: unc.std,
    uA: unc.uA,
    uB: unc.uB,
    uc: unc.uc,
    uExp: unc.uExp,
    r2FitLabel: '0.982',
    detectionLimit: 0.3,
  }
}

function doExportReport() { exportReportHTML(getReportData()) }
function doExportExcel()  { exportExcel(getReportData()) }
function doExportJson()   { exportJSON({ signal: { Bx: sig.value.Bx, By: sig.value.By, Bm: sig.value.Bm }, X, features: features.value, peaks: peaks.value }) }

onMounted(() => {
  updateClock()
  tick()
})
onUnmounted(() => {
  clearTimeout(animTimer)
  clearTimeout(clockTimer)
})
</script>

<style scoped>
.dashboard {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
  background: var(--bg);
  overflow: hidden;
}

/* ── Header ── */
.header {
  flex-shrink: 0;
  height: 58px;
  background: #04101f;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  padding: 0 16px;
  gap: 12px;
}
.header-left {
  display: flex; align-items: center; gap: 8px;
  flex: 0 0 auto;
}
.logo-icon { font-size: 24px; color: var(--accent); }
.header-title-group { display: flex; flex-direction: column; }
.header-subtitle { font-size: 12px; color: var(--accent2); }
.header-en       { font-size: 9px; color: var(--dim); letter-spacing: 1.5px; }

.header-center {
  flex: 1;
  display: flex; flex-direction: column; align-items: center;
}
.header-center h1 {
  font-size: 22px; font-weight: 700; color: var(--white);
  letter-spacing: 2px;
  text-shadow: 0 0 20px rgba(0,212,255,.5);
}
.header-subtitle-bar {
  font-size: 11px; color: var(--dim); letter-spacing: .5px;
}

.header-right {
  flex: 0 0 auto;
  display: flex; align-items: center; gap: 12px;
}
.header-tags { display: flex; gap: 8px; }
.tag { font-size: 11px; padding: 2px 8px; border-radius: 4px;
       background: rgba(255,255,255,.06); }
.tag.green { color: var(--green); }
.tag.dim   { color: var(--dim); }
.clock { font-family: 'Consolas', monospace; font-size: 13px; color: var(--accent2); white-space: nowrap; }

.status-pill {
  display: flex; align-items: center; gap: 6px;
  font-size: 12px; padding: 3px 10px; border-radius: 20px;
  border: 1px solid var(--border2); background: rgba(255,255,255,.04);
  white-space: nowrap;
}
.status-pill .dot {
  width: 7px; height: 7px; border-radius: 50%; background: var(--dim);
}
.status-pill.connected   { color: var(--green); border-color: var(--green); }
.status-pill.connected .dot { background: var(--green); box-shadow: 0 0 6px var(--green); }
.status-pill.connecting  { color: var(--yellow); }
.status-pill.connecting .dot { background: var(--yellow); }
.status-pill.error       { color: var(--red); border-color: var(--red); }
.status-pill.error .dot  { background: var(--red); }

/* ── Body ── */
.body {
  flex: 1; min-height: 0;
  display: grid;
  grid-template-columns: 27fr 43fr 30fr;
  gap: 4px;
  padding: 4px;
  overflow: hidden;
}
.col { display: flex; flex-direction: column; gap: 4px; min-height: 0; overflow: hidden; }

/* ── Footer ── */
.footer {
  flex-shrink: 0;
  height: 82px;
  background: #04101f;
  border-top: 1px solid var(--border);
}

/* ── Modal ── */
.modal-mask {
  position: fixed; inset: 0;
  background: rgba(0,0,0,.6); display: flex; align-items: center; justify-content: center;
  z-index: 999;
}
.modal {
  background: var(--panel2); border: 1px solid var(--border2);
  border-radius: 8px; padding: 24px; min-width: 340px;
  display: flex; flex-direction: column; gap: 12px;
  box-shadow: 0 8px 32px rgba(0,0,0,.6);
}
.modal h3 { color: var(--accent); font-size: 14px; font-weight: 700; }
.modal-label { font-size: 11px; color: var(--dim); }
.modal input {
  background: var(--bg); border: 1px solid var(--border2);
  color: var(--text); border-radius: 4px; padding: 8px 10px;
  font-size: 13px; outline: none; width: 100%; box-sizing: border-box;
}
.modal input:focus { border-color: var(--accent); }
.modal-btns { display: flex; gap: 8px; justify-content: flex-end; }
.btn-primary {
  background: var(--accent); color: var(--bg); border: none;
  border-radius: 4px; padding: 7px 20px; cursor: pointer; font-weight: 700;
}
.btn-ghost {
  background: transparent; color: var(--dim); border: 1px solid var(--border2);
  border-radius: 4px; padding: 7px 16px; cursor: pointer;
}
.btn-ghost:hover { border-color: var(--accent2); color: var(--accent2); }
</style>
