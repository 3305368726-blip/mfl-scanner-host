/**
 * scanEngine.ts — 自动扫描执行引擎（Vue Composable）
 *
 * 管理扫描全生命周期：参数校验 → 任务规划 → 指令发送 → 状态跟踪 → 数据收集
 * 使用 Vue 3 Composition API 实现纯响应式状态管理。
 */

import { reactive, readonly } from 'vue'
import type {
  ScanRuntime, ScanTask, ScanParams, ScanMode, ScanDataPoint,
  ScanStartFrame, ScanDataFrame, ScanProgressFrame,
  ScanCompleteFrame, ScanPausedFrame, ScanAbortedFrame, ScanErrorFrame,
} from './scanTypes'
import { ScanEngineState } from './scanTypes'
import { validateParams, planTask, generateScanCommand } from './scanPlanner'

export function useScanEngine() {
  // ── 响应式运行时状态 ──
  const runtime = reactive<ScanRuntime>({
    state: ScanEngineState.IDLE,
    task: null,
    collectedPoints: [],
    currentPointIndex: 0,
    startedAt: null,
    elapsedMs: 0,
    estimatedRemainingMs: 0,
    pointsPerSecond: 0,
    error: null,
  })

  let _device: any = null
  let _elapsedTimer: ReturnType<typeof setInterval> | null = null
  let _lastDataTime = 0   // 最后收到 scan_data 的时间戳

  // ── 内部计时器（500ms 刷新一次进度估算）──
  function _startTimer() {
    _stopTimer()
    runtime.startedAt = Date.now()
    _lastDataTime = Date.now()
    _elapsedTimer = setInterval(() => {
      if (runtime.startedAt) {
        runtime.elapsedMs = Date.now() - runtime.startedAt
        if (runtime.currentPointIndex > 0 && runtime.elapsedMs > 0) {
          runtime.pointsPerSecond = +(
            runtime.currentPointIndex / (runtime.elapsedMs / 1000)
          ).toFixed(1)
          const task = runtime.task!
          const remaining = task.totalPoints - runtime.currentPointIndex
          runtime.estimatedRemainingMs =
            runtime.pointsPerSecond > 0
              ? Math.round((remaining / runtime.pointsPerSecond) * 1000)
              : 0
        }
        // 超时保护：10 秒未收到任何数据 → 警告
        if (runtime.state === ScanEngineState.RUNNING && Date.now() - _lastDataTime > 10000) {
          console.warn('[scanEngine] 10 秒未收到数据，可能通信中断')
        }
      }
    }, 500)
  }

  function _stopTimer() {
    if (_elapsedTimer) {
      clearInterval(_elapsedTimer)
      _elapsedTimer = null
    }
  }

  // ── 注册 deviceBridge 扫描回调 ──
  function _registerCallbacks(device: any) {
    if (!device) return

    // 先清除旧回调，防止重复注册导致叠加执行
    device.clearScanCallbacks?.()

    device.onScanStart?.((frame: ScanStartFrame) => {
      console.log('[scanEngine] 收到 scan_start, 总点数:', frame.total_points)
      runtime.state = ScanEngineState.RUNNING
      _startTimer()
      _lastDataTime = Date.now()
    })

    device.onScanData?.((frame: ScanDataFrame) => {
      runtime.collectedPoints.push({
        index: frame.idx,
        x: frame.x,
        y: frame.y,
        z: frame.z,
        ch1: frame.ch1,
        ch2: frame.ch2,
        ch3: frame.ch3,
        timestamp: runtime.elapsedMs,
      })
      _lastDataTime = Date.now()
    })

    device.onScanProgress?.((frame: ScanProgressFrame) => {
      runtime.currentPointIndex = frame.done
      _lastDataTime = Date.now()
    })

    device.onScanComplete?.((frame: ScanCompleteFrame) => {
      console.log('[scanEngine] 扫描完成, 总耗时:', frame.elapsed_ms, 'ms')
      runtime.state = ScanEngineState.COMPLETED
      _stopTimer()
    })

    device.onScanPaused?.((frame: ScanPausedFrame) => {
      console.log('[scanEngine] 扫描暂停, 当前点:', frame.at_point)
      runtime.state = ScanEngineState.PAUSED
      runtime.currentPointIndex = frame.at_point
      _stopTimer()
    })

    device.onScanAborted?.((frame: ScanAbortedFrame) => {
      console.log('[scanEngine] 扫描中止, 当前点:', frame.at_point)
      runtime.state = ScanEngineState.ABORTED
      runtime.currentPointIndex = frame.at_point
      _stopTimer()
    })

    device.onScanError?.((frame: ScanErrorFrame) => {
      console.error('[scanEngine] 扫描错误:', frame.msg)
      runtime.state = ScanEngineState.ERROR
      runtime.error = frame.msg || `错误码: ${frame.code}`
      _stopTimer()
    })
  }

  // ── 公开方法 ──

  /** 启动扫描 */
  function start(mode: ScanMode, params: ScanParams, device: any): boolean {
    console.log('[scanEngine] start() 调用 mode=', mode, 'params=', JSON.stringify(params))
    console.log('[scanEngine] 设备状态:', device?.state?.status, 'mode:', device?.state?.mode)

    // 状态检查
    if (runtime.state === ScanEngineState.RUNNING) {
      console.warn('[scanEngine] 扫描已在运行中')
      return false
    }
    // 设备检查
    if (!device || device.state?.status !== 'connected') {
      runtime.state = ScanEngineState.ERROR
      runtime.error = '设备未连接，无法启动扫描'
      console.error('[scanEngine] 设备未连接!')
      return false
    }

    // 参数校验
    const validation = validateParams(mode, params)
    if (!validation.valid) {
      runtime.state = ScanEngineState.ERROR
      runtime.error = validation.errors.join('; ')
      console.error('[scanEngine] 参数校验失败:', runtime.error)
      return false
    }

    // 规划任务
    runtime.state = ScanEngineState.PLANNING
    runtime.task = planTask(mode, params)
    console.log('[scanEngine] 任务规划完成, totalPoints:', runtime.task.totalPoints)

    runtime.collectedPoints = []
    runtime.currentPointIndex = 0
    runtime.error = null
    runtime.startedAt = null
    runtime.elapsedMs = 0
    runtime.estimatedRemainingMs = 0
    runtime.pointsPerSecond = 0
    _device = device

    // 注册扫描回调（先注册再发送，避免丢帧）
    _registerCallbacks(device)

    // 生成并发送命令
    const cmd = generateScanCommand(runtime.task)
    console.log('[scanEngine] 发送 BLE 命令:', cmd)
    const sent = device.sendScanCommand?.(cmd)
    console.log('[scanEngine] sendScanCommand 返回值:', sent)

    // 启动计时器（等待 scan_start 帧触发 RUNNING 状态切换）
    // 注意：_startTimer 会在 onScanStart 回调中自动调用
    // 但需要做超时保护
    setTimeout(() => {
      if (runtime.state === ScanEngineState.PLANNING) {
        console.warn('[scanEngine] 命令已发送但 3 秒未收到 ack')
        // 不强制报错，可能是 MCU 正在初始化路径
      }
    }, 3000)

    return true
  }

  /** 暂停扫描 */
  function pause() {
    if (runtime.state !== ScanEngineState.RUNNING) return
    _device?.sendScanCommand?.('SCAN_PAUSE')
  }

  /** 恢复扫描 */
  function resume() {
    if (runtime.state !== ScanEngineState.PAUSED) return
    _device?.sendScanCommand?.('SCAN_RESUME')
    _startTimer()
  }

  /** 中止扫描 */
  function abort() {
    if (
      runtime.state !== ScanEngineState.RUNNING &&
      runtime.state !== ScanEngineState.PAUSED
    ) return
    _device?.sendScanCommand?.('SCAN_ABORT')
  }

  /** 重置引擎到空闲状态 */
  function reset() {
    _stopTimer()
    Object.assign(runtime, {
      state: ScanEngineState.IDLE,
      task: null,
      collectedPoints: [],
      currentPointIndex: 0,
      startedAt: null,
      elapsedMs: 0,
      estimatedRemainingMs: 0,
      pointsPerSecond: 0,
      error: null,
    })
    _device = null
    _lastDataTime = 0
  }

  return {
    runtime: readonly(runtime) as ScanRuntime,
    start,
    pause,
    resume,
    abort,
    reset,
  }
}
