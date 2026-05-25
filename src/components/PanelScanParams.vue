<!-- 扫描参数设置面板（可编辑，带联动） — 支持点扫/线扫/面扫完整参数 -->
<template>
  <PanelWrap title="⚙  扫描参数设置" style="flex:55 1 0">
    <div class="sp-body">
      <!-- 扫描模式 -->
      <div class="section-label">扫描模式</div>
      <div class="btn-group">
        <button
          v-for="m in MODES" :key="m"
          :class="['mode-btn', { active: scanMode === m }]"
          @click="$emit('switch-mode', m)"
        >{{ m }}</button>
      </div>
      <div class="sep"></div>

      <!-- ═══ 点扫参数 ═══ -->
      <template v-if="scanMode === '单点'">
        <div class="section-label">目标坐标</div>
        <div class="param-grid">
          <div class="param-row">
            <span class="p-label">X 坐标 (mm)</span>
            <input class="p-input" v-model.number="pointParams.pointX" type="number" min="0" max="300" step="0.5" />
          </div>
          <div class="param-row">
            <span class="p-label">Y 坐标 (mm)</span>
            <input class="p-input" v-model.number="pointParams.pointY" type="number" min="0" max="100" step="0.5" />
          </div>
          <div class="param-row">
            <span class="p-label">Z 高度 (mm)</span>
            <input class="p-input" v-model.number="pointParams.pointZ" type="number" min="0.1" max="10" step="0.1" />
          </div>
          <div class="param-row dwell-row">
            <span class="p-label">停留时间 (ms) &nbsp;<b class="gain-val">{{ pointParams.dwellMs }}</b></span>
            <input class="gain-slider" type="range" v-model.number="pointParams.dwellMs" min="100" max="10000" step="100" />
          </div>
        </div>
      </template>

      <!-- ═══ 线扫参数 ═══ -->
      <template v-if="scanMode === '线扫'">
        <div class="section-label">线扫参数</div>
        <div class="param-grid">
          <div class="param-row">
            <span class="p-label">扫描轴</span>
            <select class="p-select" v-model="lineParams.lineAxis">
              <option value="X">X 轴</option>
              <option value="Y">Y 轴</option>
            </select>
          </div>
          <div class="param-row">
            <span class="p-label">起点 (mm)</span>
            <input class="p-input" v-model.number="lineParams.lineStart" type="number" min="0" step="0.5" />
          </div>
          <div class="param-row">
            <span class="p-label">终点 (mm)</span>
            <input class="p-input" v-model.number="lineParams.lineEnd" type="number" min="0" step="0.5" />
          </div>
          <div class="param-row">
            <span class="p-label">步长 (mm)</span>
            <input class="p-input" v-model.number="lineParams.lineStep" type="number" min="0.1" step="0.05" />
          </div>
          <div class="param-row">
            <span class="p-label">速度 (mm/s)</span>
            <input class="p-input" v-model.number="lineParams.lineSpeed" type="number" min="1" max="100" step="0.5" />
          </div>
          <div class="param-row">
            <span class="p-label">Z 高度 (mm)</span>
            <input class="p-input" v-model.number="lineParams.lineZ" type="number" min="0.1" max="10" step="0.1" />
          </div>
        </div>
      </template>

      <!-- ═══ 面扫参数 ═══ -->
      <template v-if="scanMode === '面扫'">
        <div class="section-label">扫描区域</div>
        <div class="param-grid">
          <div class="param-row">
            <span class="p-label">起始坐标 (mm)</span>
            <div class="p-range">
              <input class="p-input short" v-model.number="areaParams.areaX0" type="number" min="0" step="1" placeholder="X0" />
              <span class="p-dash">,</span>
              <input class="p-input short" v-model.number="areaParams.areaY0" type="number" min="0" step="1" placeholder="Y0" />
            </div>
          </div>
          <div class="param-row">
            <span class="p-label">区域尺寸 (mm)</span>
            <div class="p-range">
              <input class="p-input short" v-model.number="areaParams.areaW" type="number" min="1" step="1" placeholder="宽" />
              <span class="p-dash">×</span>
              <input class="p-input short" v-model.number="areaParams.areaH" type="number" min="1" step="1" placeholder="高" />
            </div>
          </div>
          <div class="param-row">
            <span class="p-label">步长 (mm)</span>
            <div class="p-range">
              <input class="p-input short" v-model.number="areaParams.areaStepX" type="number" min="0.1" step="0.05" placeholder="X" />
              <span class="p-dash">×</span>
              <input class="p-input short" v-model.number="areaParams.areaStepY" type="number" min="0.1" step="0.05" placeholder="Y" />
            </div>
          </div>
          <div class="param-row">
            <span class="p-label">速度 (mm/s)</span>
            <input class="p-input" v-model.number="areaParams.areaSpeed" type="number" min="1" max="100" step="0.5" />
          </div>
          <div class="param-row">
            <span class="p-label">路径模式</span>
            <select class="p-select" v-model="areaParams.areaPathMode">
              <option value="serpentine">蛇形（往返）</option>
              <option value="unidirectional">单向（回起）</option>
            </select>
          </div>
          <div class="param-row">
            <span class="p-label">Z 高度 (mm)</span>
            <input class="p-input" v-model.number="areaParams.areaZ" type="number" min="0.1" max="10" step="0.1" />
          </div>
        </div>
      </template>

      <div class="sep"></div>

      <!-- 传感器设置 -->
      <div class="section-label">传感器设置</div>
      <div class="param-row">
        <span class="p-label">提离高度 (mm)</span>
        <input class="p-input" v-model.number="sensorParams.liftoff" type="number" min="0.1" step="0.1" />
      </div>
      <div class="param-row gain-row">
        <span class="p-label">放大增益 (dB) &nbsp;<b class="gain-val">{{ sensorParams.gain }}</b></span>
        <input class="gain-slider" type="range" v-model.number="sensorParams.gain" min="0" max="80" step="1" />
      </div>
      <div class="sep"></div>

      <!-- 传感器通道 -->
      <div class="ch-row">
        <span class="section-label" style="margin-bottom:0">传感器通道</span>
        <div class="ch-btns">
          <span
            v-for="ch in CHANNELS" :key="ch"
            :class="['ch-tag', { active: activeChannel === ch }]"
            @click="$emit('switch-channel', ch)"
          >{{ ch }}</span>
        </div>
      </div>
      <div class="sep"></div>

      <!-- 滤波设置 -->
      <div class="section-label">噪声抑制</div>
      <div class="param-row">
        <span class="p-label">滤波方式</span>
        <select class="p-select" v-model="sensorParams.filter" @change="$emit('filter-change', sensorParams.filter)">
          <option value="none">不滤波</option>
          <option value="lowpass">低通滤波</option>
          <option value="median">中值滤波</option>
          <option value="gaussian">高斯平滑（近似小波）</option>
        </select>
      </div>
      <div class="param-row" v-if="sensorParams.filter !== 'none'">
        <span class="p-label">窗口/σ</span>
        <input class="p-input" v-model.number="sensorParams.filterWindow" type="number" min="1" max="21" step="1" />
      </div>

      <!-- 应用按钮 + 开始扫描 -->
      <div class="btn-row">
        <button class="apply-btn" @click="apply">✔ 应用参数</button>
        <button class="start-scan-btn" @click="startScan">▶ 开始扫描</button>
      </div>
    </div>
  </PanelWrap>
</template>

<script setup>
import { reactive } from 'vue'
import PanelWrap from './PanelWrap.vue'

const props = defineProps({ scanMode: String, activeChannel: String })
const emit = defineEmits(['switch-mode', 'switch-channel', 'filter-change', 'params-apply', 'start-scan'])

const MODES    = ['单点', '线扫', '面扫']
const CHANNELS = ['Bx', 'By', 'Bz', '|B|']

// ── 点扫专属参数 ──
const pointParams = reactive({
  pointX: 100,
  pointY: 50,
  pointZ: 1.0,
  dwellMs: 2000,
})

// ── 线扫专属参数 ──
const lineParams = reactive({
  lineAxis: 'X',
  lineStart: 0,
  lineEnd: 200,
  lineStep: 0.5,
  lineSpeed: 20,
  lineZ: 1.0,
})

// ── 面扫专属参数 ──
const areaParams = reactive({
  areaX0: 0,
  areaY0: 0,
  areaW: 200,
  areaH: 80,
  areaStepX: 0.5,
  areaStepY: 0.5,
  areaSpeed: 20,
  areaPathMode: 'serpentine',
  areaZ: 1.0,
})

// ── 传感器/滤波参数（通用）──
const sensorParams = reactive({
  liftoff: 1.0,
  gain: 40,
  filter: 'lowpass',
  filterWindow: 5,
})

function apply() {
  emit('params-apply', {
    // 通用参数
    liftoff: sensorParams.liftoff,
    gain: sensorParams.gain,
    filter: sensorParams.filter,
    filterWindow: sensorParams.filterWindow,
    // 点扫参数
    pointX: pointParams.pointX,
    pointY: pointParams.pointY,
    pointZ: pointParams.pointZ,
    dwellMs: pointParams.dwellMs,
    // 线扫参数
    lineAxis: lineParams.lineAxis,
    lineStart: lineParams.lineStart,
    lineEnd: lineParams.lineEnd,
    lineStep: lineParams.lineStep,
    lineSpeed: lineParams.lineSpeed,
    lineZ: lineParams.lineZ,
    // 面扫参数
    areaX0: areaParams.areaX0,
    areaY0: areaParams.areaY0,
    areaW: areaParams.areaW,
    areaH: areaParams.areaH,
    areaStepX: areaParams.areaStepX,
    areaStepY: areaParams.areaStepY,
    areaSpeed: areaParams.areaSpeed,
    areaPathMode: areaParams.areaPathMode,
    areaZ: areaParams.areaZ,
  })
}

function startScan() {
  // 根据当前模式携带对应参数
  if (props.scanMode === '单点') {
    emit('start-scan', {
      x: pointParams.pointX,
      y: pointParams.pointY,
      z: pointParams.pointZ,
      dwellMs: pointParams.dwellMs,
    })
  } else if (props.scanMode === '线扫') {
    emit('start-scan', {
      axis: lineParams.lineAxis,
      start: lineParams.lineStart,
      end: lineParams.lineEnd,
      step: lineParams.lineStep,
      speed: lineParams.lineSpeed,
      z: lineParams.lineZ,
    })
  } else if (props.scanMode === '面扫') {
    emit('start-scan', {
      x0: areaParams.areaX0,
      y0: areaParams.areaY0,
      width: areaParams.areaW,
      height: areaParams.areaH,
      stepX: areaParams.areaStepX,
      stepY: areaParams.areaStepY,
      speed: areaParams.areaSpeed,
      pathMode: areaParams.areaPathMode,
      z: areaParams.areaZ,
    })
  }
}
</script>

<style scoped>
.sp-body { padding: 8px; display: flex; flex-direction: column; gap: 4px; height: 100%; overflow-y: auto; }
.sp-body::-webkit-scrollbar { width: 3px; }
.sp-body::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 3px; }
.section-label { font-size: 11px; color: var(--dim); margin-bottom: 2px; }

.btn-group { display: flex; gap: 4px; }
.mode-btn {
  flex: 1; padding: 5px 0;
  background: var(--panel2); color: var(--text);
  border: 1px solid var(--border); border-radius: 3px;
  font-size: 12px; font-weight: 700; cursor: pointer; transition: all .15s;
}
.mode-btn:hover  { border-color: var(--accent2); color: var(--accent2); }
.mode-btn.active { background: var(--accent); color: var(--bg); border-color: var(--accent); }

.sep { height: 1px; background: var(--border); margin: 2px 0; flex-shrink: 0; }

.param-grid { display: flex; flex-direction: column; gap: 3px; }
.param-row  { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.p-label    { font-size: 11px; color: var(--dim); white-space: nowrap; flex-shrink: 0; }
.p-input    {
  width: 72px; background: var(--panel2);
  border: 1px solid var(--border2); border-radius: 3px;
  color: var(--accent2); padding: 2px 5px; font-size: 12px;
  font-family: 'Consolas', monospace; text-align: right; outline: none;
}
.p-input.short { width: 48px; }
.p-input:focus  { border-color: var(--accent); }
.p-range { display: flex; align-items: center; gap: 2px; }
.p-dash  { color: var(--dim); font-size: 11px; }

.p-select {
  background: var(--panel2); border: 1px solid var(--border2); color: var(--accent2);
  border-radius: 3px; padding: 2px 4px; font-size: 11px; outline: none; cursor: pointer;
  min-width: 72px;
}
.p-select:focus { border-color: var(--accent); }

.gain-row { flex-direction: column; align-items: flex-start; gap: 2px; }
.gain-val { color: var(--accent); }
.gain-slider {
  width: 100%; height: 4px; appearance: none;
  background: linear-gradient(to right, var(--accent) 0%, var(--accent) calc(var(--pct, 50%) * 1%), var(--border2) calc(var(--pct, 50%) * 1%), var(--border2) 100%);
  border-radius: 2px; cursor: pointer; outline: none;
}
.gain-slider::-webkit-slider-thumb {
  appearance: none; width: 12px; height: 12px;
  border-radius: 50%; background: var(--accent); cursor: pointer;
}

.dwell-row { flex-direction: column; align-items: flex-start; gap: 2px; }

.ch-row  { display: flex; align-items: center; gap: 8px; }
.ch-btns { display: flex; gap: 4px; flex-wrap: wrap; }
.ch-tag  {
  padding: 2px 8px; border-radius: 3px; font-size: 11px; font-weight: 700;
  background: var(--border); color: var(--text); cursor: pointer; transition: all .15s;
}
.ch-tag:hover  { background: var(--border2); }
.ch-tag.active { background: var(--accent); color: var(--bg); }

.btn-row {
  display: flex;
  gap: 4px;
  margin-top: 4px;
  flex-shrink: 0;
}

.apply-btn {
  flex: 1;
  padding: 6px 0;
  background: rgba(0,212,255,.12); border: 1px solid var(--accent);
  color: var(--accent); border-radius: 3px; font-size: 12px; font-weight: 700;
  cursor: pointer; transition: all .15s;
}
.apply-btn:hover { background: var(--accent); color: var(--bg); }

.start-scan-btn {
  flex: 1;
  padding: 6px 0;
  background: rgba(0,230,118,.12); border: 1px solid var(--green);
  color: var(--green); border-radius: 3px; font-size: 12px; font-weight: 700;
  cursor: pointer; transition: all .15s;
}
.start-scan-btn:hover { background: var(--green); color: var(--bg); }
</style>
