/**
 * 单片机数据接入层 — v3.0
 * 支持三种连接模式：
 *   1. Web Bluetooth API（BLE，与 ESP32-S3 直连）— 双特征通道
 *   2. Web Serial API（USB 串口）
 *   3. WebSocket（ESP32 WiFi）
 *
 * ESP32 BLE 双特征架构（MCU 固件 v2.0+）：
 *   主特征 (beb5483e-...26a8):  命令收发 | 状态上报 | MFL 数据 — READ|WRITE|NOTIFY
 *   TMR特征 (d1a2b3c4-...9abc):  三通道传感器数据           — READ|NOTIFY
 *   两个特征共享同一 Service: 4fafc201-...914b
 *   数据帧分隔: \r\n
 */

import { reactive } from 'vue'

// ── ESP32 BLE 常量（必须与 BLE.h 完全一致）──
const BLE_SERVICE_UUID        = '4fafc201-1fb5-459e-8fcc-c5c9c331914b'
const BLE_CHARACTERISTIC_UUID  = 'beb5483e-36e1-4688-b7f5-ea07361b26a8'
const BLE_TMR_CHAR_UUID        = 'd1a2b3c4-5678-4abc-9def-123456789abc'

const state = reactive({
  status: 'disconnected',
  mode: 'simulation',
  error: '',
  lastPacket: null,      // 主特征最新数据包 (JSON: Bx/By/Bm/pos/t 或 status/ack)
  tmrPacket: null,       // TMR 特征最新数据包 ({ ch1, ch2, ch3 })
  deviceName: '',
})

// ── 连接句柄 ──
let _port       = null   // Web Serial
let _ws         = null   // WebSocket
let _bleDev     = null   // BluetoothDevice
let _bleChar    = null   // BLE 主特征（命令收发 + 状态）
let _bleTmrChar = null   // BLE TMR 特征（传感器数据）
let _bleServer  = null   // GATT Server
let _reader     = null
let _bleBuf     = ''     // 主特征接收缓冲区
let _bleTmrBuf  = ''     // TMR 特征接收缓冲区

// ── 扫描回调注册表 ──
const _scanCallbacks = {
  onScanStart: [],
  onScanData: [],
  onScanProgress: [],
  onScanComplete: [],
  onScanPaused: [],
  onScanAborted: [],
  onScanError: [],
}

// ════════════════════════════════════════════════════
//   BLE 蓝牙连接（Web Bluetooth API）
// ════════════════════════════════════════════════════

/**
 * 连接 ESP32-S3 BLE 设备
 * 要求浏览器支持 Web Bluetooth API（Chrome 79+ / Edge 79+）
 */
async function connectBLE() {
  if (!navigator.bluetooth) {
    state.error = '浏览器不支持 Web Bluetooth API，请使用 Chrome/Edge 79+'
    state.status = 'error'
    return false
  }

  // 先断开任何已有连接（防止多连接串扰）
  await disconnect()

  try {
    state.status = 'connecting'
    state.mode = 'ble'

    // 1. 请求 BLE 设备（按 Service UUID 过滤，提高发现效率）
    _bleDev = await navigator.bluetooth.requestDevice({
      filters: [{ services: [BLE_SERVICE_UUID] }],
      optionalServices: [],
    })

    state.deviceName = _bleDev.name || 'ESP32-S3'
    console.log('[BLE] 已选择设备:', state.deviceName)

    // 监听设备断开
    _bleDev.addEventListener('gattserverdisconnected', _onBLEDisconnect)

    // 2. 连接 GATT 服务器
    _bleServer = await _bleDev.gatt.connect()
    console.log('[BLE] GATT 已连接')

    // 3. 获取 Service
    const service = await _bleServer.getPrimaryService(BLE_SERVICE_UUID)
    console.log('[BLE] Service 已发现')

    // 4. 获取 Characteristic
    _bleChar = await service.getCharacteristic(BLE_CHARACTERISTIC_UUID)
    console.log('[BLE] Characteristic 已发现, properties:', {
      read: _bleChar.properties.read,
      write: _bleChar.properties.write,
      notify: _bleChar.properties.notify,
    })

    // 5. 订阅主特征 NOTIFY 通知
    await _bleChar.startNotifications()
    _bleChar.addEventListener('characteristicvaluechanged', _onBLEValueChanged)
    console.log('[BLE] 主特征已订阅 ✅')

    // ══════════════════════════════════════════════
    // 6. 发现并订阅 TMR 传感器特征（新增于 MCU 固件 v2.0）
    // ══════════════════════════════════════════════
    try {
      _bleTmrChar = await service.getCharacteristic(BLE_TMR_CHAR_UUID)
      console.log('[BLE] TMR 特征已发现, properties:', {
        read: _bleTmrChar.properties.read,
        notify: _bleTmrChar.properties.notify,
      })
      if (_bleTmrChar.properties.notify) {
        await _bleTmrChar.startNotifications()
        _bleTmrChar.addEventListener('characteristicvaluechanged', _onTMRValueChanged)
        console.log('[BLE] TMR 特征已订阅 ✅')
      } else {
        console.warn('[BLE] TMR 特征不支持 NOTIFY')
      }
    } catch (tmrErr) {
      // TMR 特征可能不存在（旧固件），不阻塞主连接
      console.warn('[BLE] TMR 特征未发现（可能为旧固件）:', tmrErr.message)
      _bleTmrChar = null
    }

    state.status = 'connected'
    state.error = ''
    return true

  } catch (e) {
    console.error('[BLE] 连接失败:', e)
    state.error = `BLE 连接失败: ${e.message}`
    state.status = 'error'
    await _cleanBLE()
    return false
  }
}

/** BLE 主特征通知回调 — 命令确认/状态上报/MFL数据 (JSON/CSV) */
function _onBLEValueChanged(event) {
  const value = event.target.value
  if (!value) return

  const decoder = new TextDecoder()
  _bleBuf += decoder.decode(value, { stream: true })

  const lines = _bleBuf.split('\r\n')
  _bleBuf = lines.pop()

  for (const line of lines) {
    _parseFrame(line.trim())
  }
}

/** BLE TMR 特征通知回调 — 三通道传感器数据 (CSV: "ch1,ch2,ch3") */
function _onTMRValueChanged(event) {
  const value = event.target.value
  if (!value) return

  const decoder = new TextDecoder()
  _bleTmrBuf += decoder.decode(value, { stream: true })

  const lines = _bleTmrBuf.split('\r\n')
  _bleTmrBuf = lines.pop()

  for (const line of lines) {
    _parseTMRFrame(line.trim())
  }
}

/** BLE 设备断开回调 */
function _onBLEDisconnect() {
  console.log('[BLE] 设备已断开')
  _cleanBLE()
  _clearDeviceState()
  state.status = 'disconnected'
  state.mode = 'simulation'
}

/** 通过 BLE write 向 ESP32 发送命令字符串 */
async function bleSendCommand(cmd) {
  if (!_bleChar || state.status !== 'connected') {
    console.warn('[BLE] 未连接，无法发送命令')
    return false
  }
  try {
    const encoder = new TextEncoder()
    await _bleChar.writeValue(encoder.encode(cmd))
    console.log('[BLE] 已发送命令:', cmd)
    return true
  } catch (e) {
    console.error('[BLE] 发送失败:', e)
    return false
  }
}

async function _cleanBLE() {
  if (_bleTmrChar) {
    try { await _bleTmrChar.stopNotifications() } catch {}
    _bleTmrChar = null
  }
  if (_bleChar) {
    try { await _bleChar.stopNotifications() } catch {}
    _bleChar = null
  }
  if (_bleServer) {
    try { _bleServer.disconnect() } catch {}
    _bleServer = null
  }
  _bleDev = null
  _bleBuf = ''
  _bleTmrBuf = ''
}

// ════════════════════════════════════════════════════
//   USB 串口连接（Web Serial API）
// ════════════════════════════════════════════════════

/**
 * 连接 USB 串口（ESP32 通过 USB-CDC 连接的虚拟串口）
 * @param {number} baudRate  波特率，默认 115200
 */
async function connectSerial(baudRate = 115200) {
  if (!('serial' in navigator)) {
    state.error = '浏览器不支持 Web Serial API，请使用 Chrome/Edge 89+'
    state.status = 'error'
    return false
  }
  // 先断开任何已有连接（防止多连接串扰）
  await disconnect()

  try {
    state.status = 'connecting'
    state.mode = 'serial'
    _port = await navigator.serial.requestPort()
    await _port.open({ baudRate })
    state.status = 'connected'
    state.error = ''
    _readSerial()
    return true
  } catch (e) {
    state.error = e.message
    state.status = 'error'
    return false
  }
}

async function _readSerial() {
  _reader = _port.readable.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  try {
    while (true) {
      const { value, done } = await _reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop()
      for (const line of lines) {
        _parseFrame(line.trim())
      }
    }
  } catch (e) {
    if (state.status === 'connected') {
      state.error = '串口读取中断: ' + e.message
      state.status = 'error'
    }
  } finally {
    _reader.releaseLock()
  }
}

// ════════════════════════════════════════════════════
//   WebSocket 连接（ESP32 WiFi）
// ════════════════════════════════════════════════════

function connectWebSocket(url = 'ws://192.168.1.20:8080') {
  // 先断开任何已有连接（防止多连接串扰）
  // 注意：disconnect() 是 async，但 WS 连接可立即执行
  if (_ws) { _ws.close(); _ws = null }
  if (_bleDev) { _cleanBLE(); _bleDev = null }
  if (_reader) { try { _reader.cancel().catch(()=>{}) } catch {}; _reader = null }
  if (_port)   { try { _port.close().catch(()=>{}) }     catch {}; _port = null }
  _clearDeviceState()

  state.status = 'connecting'
  state.mode = 'websocket'
  _ws = new WebSocket(url)
  _ws.onopen  = () => { state.status = 'connected'; state.error = '' }
  _ws.onclose = () => { state.status = 'disconnected' }
  _ws.onerror = (e) => { state.error = 'WebSocket 连接失败'; state.status = 'error' }
  _ws.onmessage = (e) => _parseFrame(e.data)
}

// ════════════════════════════════════════════════════
//   数据帧解析
// ════════════════════════════════════════════════════

/**
 * 解析主特征数据帧
 * 支持 JSON 和 5 列 CSV (Bx,By,Bm,pos,t)
 */
function _parseFrame(raw) {
  if (!raw) return
  try {
    let packet
    if (raw.startsWith('{')) {
      packet = JSON.parse(raw)

      // ── 扫描帧路由：检测 "type" 字段分发到对应回调 ──
      if (packet && typeof packet.type === 'string') {
        // 诊断日志（非 ack/move_done 帧）
        if (packet.type !== 'ack' && packet.type !== 'move_done') {
          console.log('[DEV] 收到帧:', packet.type, JSON.stringify(packet).slice(0, 120))
        }
        switch (packet.type) {
          case 'scan_start':
            for (const cb of _scanCallbacks.onScanStart) { try { cb(packet) } catch {} }
            break
          case 'scan_data':
            for (const cb of _scanCallbacks.onScanData) { try { cb(packet) } catch {} }
            break
          case 'scan_progress':
            for (const cb of _scanCallbacks.onScanProgress) { try { cb(packet) } catch {} }
            break
          case 'scan_complete':
            for (const cb of _scanCallbacks.onScanComplete) { try { cb(packet) } catch {} }
            break
          case 'scan_paused':
            for (const cb of _scanCallbacks.onScanPaused) { try { cb(packet) } catch {} }
            break
          case 'scan_aborted':
            for (const cb of _scanCallbacks.onScanAborted) { try { cb(packet) } catch {} }
            break
          case 'scan_error':
            for (const cb of _scanCallbacks.onScanError) { try { cb(packet) } catch {} }
            break
          case 'ack':
          case 'move_done':
            // 这些帧仅用于内部确认，不存入 lastPacket 也不影响 MFL 数据流
            return
        }
        // scan_* 帧不覆盖 lastPacket（不影响原有 MFL 数据解析）
        if (packet.type && (
          packet.type.startsWith('scan_') ||
          packet.type === 'ack' || packet.type === 'move_done'
        )) {
          return
        }
      }
    } else {
      const parts = raw.split(',')
      if (parts.length < 3) return
      if (parts.length >= 5) {
        // 5 列格式: Bx,By,Bm,pos,t
        const [Bx, By, Bm, pos, t] = parts.map(Number)
        if (isNaN(Bx) || isNaN(By) || isNaN(Bm)) return
        packet = { Bx, By, Bm, pos, t }
      } else if (parts.length === 3) {
        // 3 列可能是 TMR 数据被误路由到主特征 — 静默丢弃
        return
      } else {
        const [Bx, By, Bm] = parts.map(Number)
        if (isNaN(Bx)) return
        packet = { Bx, By, Bm }
      }
    }
    state.lastPacket = packet
  } catch {
    // 忽略无效帧
  }
}

/**
 * 解析 TMR 特征数据帧
 * 格式: "ch1,ch2,ch3" (CSV, 3 列浮点)
 * 存储到 state.tmrPacket: { ch1, ch2, ch3 }
 */
function _parseTMRFrame(raw) {
  if (!raw) return
  try {
    const parts = raw.split(',')
    if (parts.length < 3) return
    const [ch1, ch2, ch3] = parts.map(Number)
    if (isNaN(ch1) || isNaN(ch2) || isNaN(ch3)) return
    state.tmrPacket = { ch1: +ch1.toFixed(2), ch2: +ch2.toFixed(2), ch3: +ch3.toFixed(2) }
  } catch {
    // 忽略
  }
}

// ════════════════════════════════════════════════════
//   扫描回调管理
// ════════════════════════════════════════════════════

function clearScanCallbacks() {
  for (const key of Object.keys(_scanCallbacks)) {
    _scanCallbacks[key] = []
  }
}

// ════════════════════════════════════════════════════
//   统一的状态清理（所有断开/连接前均调用）
// ════════════════════════════════════════════════════

function _clearDeviceState() {
  state.lastPacket = null
  state.tmrPacket = null
  state.error = ''
  state.deviceName = ''
  _bleBuf = ''
  _bleTmrBuf = ''
  clearScanCallbacks()
}

// ════════════════════════════════════════════════════
//   断开所有连接
// ════════════════════════════════════════════════════

async function disconnect() {
  if (_reader) { try { await _reader.cancel() } catch {} }
  if (_port)   { try { await _port.close() }    catch {} }
  if (_ws)     { _ws.onclose = null; _ws.close() } // 先摘除回调再关闭
  await _cleanBLE()
  _port = null; _ws = null; _reader = null
  _clearDeviceState()
  state.status = 'disconnected'
  state.mode = 'simulation'
}

// ════════════════════════════════════════════════════
//   Vue Composable
// ════════════════════════════════════════════════════

export function useDevice() {
  return {
    state,
    connectBLE,
    connectSerial,
    connectWebSocket,
    bleSendCommand,
    disconnect,

    // ── 扫描协议方法 ──
    sendScanCommand(cmd) {
      return bleSendCommand(cmd)
    },
    onScanStart(cb)   { _scanCallbacks.onScanStart.push(cb) },
    onScanData(cb)    { _scanCallbacks.onScanData.push(cb) },
    onScanProgress(cb){ _scanCallbacks.onScanProgress.push(cb) },
    onScanComplete(cb){ _scanCallbacks.onScanComplete.push(cb) },
    onScanPaused(cb)  { _scanCallbacks.onScanPaused.push(cb) },
    onScanAborted(cb) { _scanCallbacks.onScanAborted.push(cb) },
    onScanError(cb)   { _scanCallbacks.onScanError.push(cb) },
    clearScanCallbacks,
  }
}

export { BLE_SERVICE_UUID, BLE_CHARACTERISTIC_UUID, BLE_TMR_CHAR_UUID }
