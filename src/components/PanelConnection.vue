<!-- 左栏：连接与数据流状态 + 仪表盘 -->
<template>
  <PanelWrap title="🔌  连接与数据流状态" style="flex:45 1 0">
    <div class="conn-body">
      <!-- 状态列表 -->
      <div class="kv-list">
        <div class="kv-row">
          <span class="kv-key">传输协议</span>
          <span class="kv-val">{{ modeLabel }}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">设备名称</span>
          <span class="kv-val" :style="deviceNameColor">{{ deviceName }}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">连接状态</span>
          <span class="kv-val" :style="connColor">{{ statusIcon }} {{ statusText }}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">数据状态</span>
          <span class="kv-val" :style="connColor">{{ dataStateIcon }} {{ dataStateText }}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">数据速率</span>
          <span class="kv-val accent">{{ dataRate.toFixed(2) }} kB/s</span>
        </div>
        <div class="kv-row" v-if="errorMsg">
          <span class="kv-key err-label">错误</span>
          <span class="kv-val err">{{ errorMsg }}</span>
        </div>
      </div>

      <!-- TMR 传感器读数（连接时显示） -->
      <div v-if="tmrCh1 !== undefined" class="tmr-section">
        <div class="sep"></div>
        <span class="tmr-title">🧲 TMR 传感器</span>
        <div class="tmr-channels">
          <div class="tmr-ch">
            <span class="tmr-label">CH1</span>
            <span class="tmr-val">{{ tmrCh1.toFixed(2) }}</span>
            <span class="tmr-unit">mV</span>
          </div>
          <div class="tmr-ch">
            <span class="tmr-label">CH2</span>
            <span class="tmr-val">{{ tmrCh2.toFixed(2) }}</span>
            <span class="tmr-unit">mV</span>
          </div>
          <div class="tmr-ch">
            <span class="tmr-label">CH3</span>
            <span class="tmr-val">{{ tmrCh3.toFixed(2) }}</span>
            <span class="tmr-unit">mV</span>
          </div>
        </div>
      </div>

      <!-- 连接按钮 -->
      <div class="conn-btns">
        <button class="c-btn ble"    @click="$emit('connect-ble')"    :disabled="connecting">🔵 BLE蓝牙</button>
        <button class="c-btn serial" @click="$emit('connect-serial')" :disabled="connecting">🔌 USB串口</button>
        <button class="c-btn ws"     @click="$emit('connect-ws')"     :disabled="connecting">📡 WiFi</button>
      </div>
      <div class="conn-btns" style="margin-top:0">
        <button class="c-btn cmd"    @click="showCmdBox = !showCmdBox">⚡ BLE命令</button>
        <button class="c-btn disc"   @click="$emit('disconnect')">✕ 断开</button>
      </div>

      <!-- BLE 命令输入框 -->
      <div v-if="showCmdBox" class="cmd-box">
        <input v-model="bleCmd" placeholder="发送命令到设备…" @keyup.enter="sendCmd" spellcheck="false" />
        <button class="c-btn cmd-send" @click="sendCmd">发送</button>
      </div>

      <div class="sep"></div>

      <!-- SVG 半圆仪表盘 -->
      <div class="gauge-wrap">
        <span class="gauge-label">数据健康度</span>
        <svg width="140" height="96" viewBox="0 0 140 96">
          <path :d="arcPath(0, 1)" fill="none" stroke="#254f8a" stroke-width="12" stroke-linecap="round"/>
          <path :d="arcPath(0, healthRatio)" fill="none" :stroke="gaugeColor" stroke-width="10" stroke-linecap="round"
            style="transition: stroke-dashoffset .4s"/>
          <line :x1="70" :y1="84"
                :x2="70 + 46*Math.cos(Math.PI*(1-healthRatio))"
                :y2="84 - 46*Math.sin(Math.PI*(1-healthRatio))"
                stroke="white" stroke-width="2.5" stroke-linecap="round"/>
          <circle cx="70" cy="84" r="5" :fill="gaugeColor"/>
          <text x="70" y="70" text-anchor="middle" font-size="15" font-weight="700" :fill="gaugeColor"
                font-family="Microsoft YaHei,sans-serif">{{ Math.round(healthRatio*100) }}%</text>
        </svg>
      </div>
    </div>
  </PanelWrap>
</template>

<script setup>
import { ref, computed } from 'vue'
import PanelWrap from './PanelWrap.vue'

const props = defineProps({
  device:     Object,
  dataRate:   Number,
  healthRatio: Number,
  bleSendCommand: Function,
  // TMR 传感器数据
  tmrCh1:  { type: Number, default: 0 },
  tmrCh2:  { type: Number, default: 0 },
  tmrCh3:  { type: Number, default: 0 },
})
defineEmits(['connect-serial', 'connect-ws', 'connect-ble', 'disconnect'])

const showCmdBox = ref(false)
const bleCmd = ref('')

function sendCmd() {
  if (!bleCmd.value.trim()) return
  props.bleSendCommand?.(bleCmd.value.trim())
  bleCmd.value = ''
}

const deviceState = computed(() => props.device?.state ?? {})
const isConnected = computed(() => deviceState.value.status === 'connected')
const connecting  = computed(() => deviceState.value.status === 'connecting')

const modeLabel = computed(() => {
  const m = deviceState.value.mode
  return m === 'ble' ? 'BLE 蓝牙 4.2+' : m === 'serial' ? 'USB-CDC 串口' : m === 'websocket' ? 'WebSocket/WiFi' : '模拟数据'
})

const deviceName = computed(() => {
  if (isConnected.value && deviceState.value.mode === 'ble') return deviceState.value.deviceName || 'ESP32-S3'
  return deviceState.value.deviceName || '—'
})

const deviceNameColor = computed(() =>
  isConnected.value ? 'color:var(--accent)' : 'color:var(--dim)'
)

const connColor  = computed(() => isConnected.value ? 'var(--green)' : deviceState.value.status === 'error' ? 'var(--red)' : 'var(--dim)')
const statusIcon = computed(() => isConnected.value ? '●' : deviceState.value.status === 'connecting' ? '◑' : '○')
const statusText = computed(() => {
  const s = deviceState.value.status
  return s === 'connected' ? '已连接' : s === 'connecting' ? '连接中…' : s === 'error' ? '错误' : '未连接'
})
const dataStateIcon = computed(() => isConnected.value ? '●' : '—')
const dataStateText = computed(() => isConnected.value ? '正常' : '模拟')
const errorMsg = computed(() => deviceState.value.error || '')

const gaugeColor = computed(() => {
  const r = props.healthRatio
  return r > 0.6 ? 'var(--accent)' : r > 0.3 ? 'var(--yellow)' : 'var(--red)'
})

function arcPath(start, end) {
  const cx = 70, cy = 84, r = 54
  const a2 = Math.PI * (1 - end)
  const x2 = cx + r * Math.cos(a2)
  const y2 = cy - r * Math.sin(a2)
  const large = (end - start) > 0.5 ? 1 : 0
  return `M ${cx - r} ${cy} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`
}
</script>

<style scoped>
.conn-body { padding: 8px; display: flex; flex-direction: column; gap: 4px; height: 100%; overflow-y: auto; }
.conn-body::-webkit-scrollbar { width: 2px; }
.conn-body::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 2px; }

.kv-list { display: flex; flex-direction: column; gap: 2px; }
.kv-row  { display: flex; justify-content: space-between; align-items: center; }
.kv-key  { font-size: 11px; color: var(--dim); white-space: nowrap; }
.kv-val  { font-size: 12px; font-weight: 700; color: var(--accent2); font-family: 'Consolas', monospace; text-align: right; }
.kv-val.accent { color: var(--accent2); }
.kv-val.err    { color: var(--red); font-size: 10px; font-weight: 400; }
.err-label     { color: var(--red) !important; }

.conn-btns { display: flex; gap: 4px; }
.c-btn {
  flex: 1; padding: 5px 0; border: none; border-radius: 3px;
  font-size: 11px; font-weight: 700; cursor: pointer; transition: all .15s;
  white-space: nowrap;
}
.c-btn:disabled { opacity: .4; cursor: not-allowed; }
.c-btn:hover:not(:disabled) { opacity: .85; }

.c-btn.ble    { background: #1a6ea5; color: var(--white); }  /* 蓝牙蓝 */
.c-btn.serial { background: var(--accent); color: var(--bg); }
.c-btn.ws     { background: var(--accent3); color: var(--white); }
.c-btn.cmd    { background: rgba(26,110,165,.15); color: #4db8ff; border: 1px solid rgba(26,110,165,.4); font-size: 10px; }
.c-btn.disc   { background: var(--border2); color: var(--text); }
.c-btn.cmd-send { flex: 0 0 auto; width: 48px; background: #1a6ea5; color: white; padding: 3px 0; font-size: 10px; }

/* BLE 命令输入 */
.cmd-box {
  display: flex; gap: 4px; margin-top: 2px;
}
.cmd-box input {
  flex: 1; min-width: 0;
  background: var(--panel2); border: 1px solid var(--border2);
  color: var(--text); border-radius: 3px; padding: 4px 8px;
  font-size: 11px; outline: none;
}
.cmd-box input:focus { border-color: #1a6ea5; }

.sep { height: 1px; background: var(--border); margin: 2px 0; flex-shrink: 0; }

.gauge-wrap { display: flex; flex-direction: column; align-items: center; gap: 0; flex-shrink: 0; }
.gauge-label { font-size: 11px; color: var(--dim); }

/* TMR 传感器数据显示 */
.tmr-section { display: flex; flex-direction: column; gap: 3px; flex-shrink: 0; }
.tmr-title   { font-size: 10px; color: var(--accent2); font-weight: 700; letter-spacing: .5px; padding-left: 2px; }
.tmr-channels { display: flex; gap: 4px; }
.tmr-ch {
  flex: 1; background: var(--panel2); border: 1px solid var(--border);
  border-radius: 3px; display: flex; flex-direction: column; align-items: center;
  padding: 4px 2px; gap: 0;
}
.tmr-label { font-size: 9px; color: var(--dim); }
.tmr-val   { font-size: 14px; font-weight: 700; color: var(--accent2); font-family: 'Consolas',monospace; line-height: 1.2; }
.tmr-unit  { font-size: 8px; color: var(--dim); }
</style>
