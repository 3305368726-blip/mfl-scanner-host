/**
 * scanPlanner.ts — 自动扫描路径规划器
 *
 * 提供三种扫描模式的参数校验、任务规划和 MCU 指令生成。
 * 所有坐标单位均为 mm，由下位机根据 STEPS_PER_MM 常量自行换算。
 */

import type {
  ScanMode, ScanParams, ScanTask,
  PointScanParams, LineScanParams, AreaScanParams,
  ValidationResult,
} from './scanTypes'

// ═══════════════════════════════════════════════════
//  参数范围常量（与下位机 scanner.h 保持一致）
// ═══════════════════════════════════════════════════
const X_MAX = 300
const Y_MAX = 100
const Z_MIN = 0.1
const Z_MAX = 10
const DWELL_MIN = 100
const DWELL_MAX = 30000
const SPEED_MIN = 1
const SPEED_MAX = 100
const STEP_MIN = 0.1

// ═══════════════════════════════════════════════════
//  参数校验
// ═══════════════════════════════════════════════════

export function validateParams(
  mode: ScanMode,
  params: ScanParams,
): ValidationResult {
  const errors: string[] = []

  switch (mode) {
    case 'point': {
      const p = params as PointScanParams
      if (p.x == null || isNaN(p.x) || p.x < 0 || p.x > X_MAX) errors.push(`X 坐标超出范围 (0~${X_MAX}mm)`)
      if (p.y == null || isNaN(p.y) || p.y < 0 || p.y > Y_MAX) errors.push(`Y 坐标超出范围 (0~${Y_MAX}mm)`)
      if (p.z == null || isNaN(p.z) || p.z < Z_MIN || p.z > Z_MAX) errors.push(`Z 高度超出范围 (${Z_MIN}~${Z_MAX}mm)`)
      if (p.dwellMs == null || isNaN(p.dwellMs) || p.dwellMs < DWELL_MIN || p.dwellMs > DWELL_MAX)
        errors.push(`停留时间超出范围 (${DWELL_MIN}~${DWELL_MAX}ms)`)
      break
    }
    case 'line': {
      const p = params as LineScanParams
      if (p.axis !== 'X' && p.axis !== 'Y') errors.push('扫描方向必须为 X 或 Y')
      if (p.start == null || isNaN(p.start) || p.start < 0) errors.push('起点坐标无效')
      if (p.end == null || isNaN(p.end) || p.end < 0) errors.push('终点坐标无效')
      if (p.start === p.end) errors.push('起点与终点不能相同')
      if (p.axis === 'X' && (p.start > X_MAX || p.end > X_MAX)) errors.push(`X 轴坐标超限 (0~${X_MAX}mm)`)
      if (p.axis === 'Y' && (p.start > Y_MAX || p.end > Y_MAX)) errors.push(`Y 轴坐标超限 (0~${Y_MAX}mm)`)
      if (p.step == null || isNaN(p.step) || p.step < STEP_MIN) errors.push(`步长不能小于 ${STEP_MIN}mm`)
      if (p.speed == null || isNaN(p.speed) || p.speed < SPEED_MIN || p.speed > SPEED_MAX)
        errors.push(`速度超出范围 (${SPEED_MIN}~${SPEED_MAX}mm/s)`)
      if (p.z == null || isNaN(p.z) || p.z < Z_MIN || p.z > Z_MAX) errors.push(`Z 高度超出范围 (${Z_MIN}~${Z_MAX}mm)`)
      if (Math.abs(p.end - p.start) < p.step) errors.push('步长大于扫描范围')
      break
    }
    case 'area': {
      const p = params as AreaScanParams
      if (p.width == null || isNaN(p.width) || p.width <= 0) errors.push('区域宽度必须大于 0')
      if (p.height == null || isNaN(p.height) || p.height <= 0) errors.push('区域高度必须大于 0')
      if (p.x0 == null || isNaN(p.x0) || p.x0 < 0) errors.push('起始 X 坐标无效')
      if (p.y0 == null || isNaN(p.y0) || p.y0 < 0) errors.push('起始 Y 坐标无效')
      if (p.x0 + p.width > X_MAX) errors.push(`X 方向超出量程 (${X_MAX}mm)`)
      if (p.y0 + p.height > Y_MAX) errors.push(`Y 方向超出量程 (${Y_MAX}mm)`)
      if (p.stepX == null || isNaN(p.stepX) || p.stepX < STEP_MIN) errors.push(`X 步长不能小于 ${STEP_MIN}mm`)
      if (p.stepY == null || isNaN(p.stepY) || p.stepY < STEP_MIN) errors.push(`Y 步长不能小于 ${STEP_MIN}mm`)
      if (p.speed == null || isNaN(p.speed) || p.speed < SPEED_MIN || p.speed > SPEED_MAX)
        errors.push(`速度超出范围 (${SPEED_MIN}~${SPEED_MAX}mm/s)`)
      if (p.z == null || isNaN(p.z) || p.z < Z_MIN || p.z > Z_MAX) errors.push(`Z 高度超出范围 (${Z_MIN}~${Z_MAX}mm)`)
      // 避免过大面扫导致浏览器卡死
      const cols = Math.ceil(p.width / p.stepX) + 1
      const rows = Math.ceil(p.height / p.stepY) + 1
      if (cols * rows > 200000) errors.push('面扫总点数超过 20 万，请增大步长或缩小区域')
      break
    }
  }

  return { valid: errors.length === 0, errors }
}

// ═══════════════════════════════════════════════════
//  任务规划
// ═══════════════════════════════════════════════════

/** 计算总点数 */
function calcTotalPoints(mode: ScanMode, params: ScanParams): number {
  switch (mode) {
    case 'point':
      return 1
    case 'line': {
      const p = params as LineScanParams
      return Math.ceil(Math.abs(p.end - p.start) / p.step) + 1
    }
    case 'area': {
      const p = params as AreaScanParams
      const cols = Math.ceil(p.width / p.stepX) + 1
      const rows = Math.ceil(p.height / p.stepY) + 1
      return cols * rows
    }
  }
}

/** 创建扫描任务 */
export function planTask(mode: ScanMode, params: ScanParams): ScanTask {
  return {
    id: `scan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    mode,
    params,
    totalPoints: calcTotalPoints(mode, params),
    createdAt: Date.now(),
  }
}

// ═══════════════════════════════════════════════════
//  MCU 指令生成
// ═══════════════════════════════════════════════════

/** 将扫描任务序列化为下位机可识别的命令字符串 */
export function generateScanCommand(task: ScanTask): string {
  switch (task.mode) {
    case 'point': {
      const p = task.params as PointScanParams
      return `SCAN_POINT ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)} ${Math.round(p.dwellMs)}`
    }
    case 'line': {
      const p = task.params as LineScanParams
      return `SCAN_LINE ${p.axis} ${p.start.toFixed(1)} ${p.end.toFixed(1)} ${p.step.toFixed(1)} ${p.speed.toFixed(1)} ${p.z.toFixed(1)}`
    }
    case 'area': {
      const p = task.params as AreaScanParams
      const modeFlag = p.pathMode === 'serpentine' ? 0 : 1
      return `SCAN_AREA ${p.x0.toFixed(1)} ${p.y0.toFixed(1)} ${p.width.toFixed(1)} ${p.height.toFixed(1)} ${p.stepX.toFixed(1)} ${p.stepY.toFixed(1)} ${p.speed.toFixed(1)} ${modeFlag} ${p.z.toFixed(1)}`
    }
  }
}

/** 生成 MOVE_TO 手动定位指令 */
export function generateMoveToCmd(x: number, y: number, z: number): string {
  return `MOVE_TO ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`
}
