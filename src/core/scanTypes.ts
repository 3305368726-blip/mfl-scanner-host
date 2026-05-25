// ═══════════════════════════════════════════════════════════
//  src/core/scanTypes.ts  —  三维磁探伤自动扫描类型系统
// ═══════════════════════════════════════════════════════════

// ─── 基础几何类型 ───

/** 单个路径点（规划阶段使用，仅存在于上位机内存中用于校验和预览） */
export interface ScanWaypoint {
  index: number       // 采集序号，从 0 开始
  x: number           // X 坐标 (mm)，保留 1 位小数
  y: number           // Y 坐标 (mm)，保留 1 位小数
  z: number           // Z 高度 (mm)，保留 1 位小数
  dwellMs: number     // 到位后停留时间 (ms)，默认 300
}

/** 单点采集结果（从 MCU 通过 BLE NOTIFY 回传，对应 scan_data 帧） */
export interface ScanDataPoint {
  index: number       // 采集序号，从 0 开始
  x: number           // X 坐标 (mm)
  y: number           // Y 坐标 (mm)
  z: number           // Z 高度 (mm)
  ch1: number         // TMR 通道 1 电压值 (mV)，经滤波处理
  ch2: number         // TMR 通道 2 电压值 (mV)，经滤波处理
  ch3: number         // TMR 通道 3 电压值 (mV)，经滤波处理
  timestamp: number   // 采集时刻 (ms)，相对于扫描开始时间
}

// ─── 扫描模式枚举 ───

/** 扫描模式 */
export type ScanMode = 'point'   // 点扫：单点定位采集
                      | 'line'   // 线扫：沿单轴逐点采集
                      | 'area'   // 面扫：二维区域逐行采集

/** 面扫路径模式 */
export type AreaPathMode = 'serpentine'      // 蛇形路径：奇数行反向，连续走不用回起点
                          | 'unidirectional' // 单向路径：每行采集完回到起点侧再走下一行

// ─── 各模式扫描参数 ───

/** 点扫参数 */
export interface PointScanParams {
  x: number           // 目标 X 坐标 (mm)，范围 0 ~ 300
  y: number           // 目标 Y 坐标 (mm)，范围 0 ~ 100
  z: number           // 目标 Z 高度 (mm)，范围 0.1 ~ 10
  dwellMs: number     // 停留时间 (ms)，范围 100 ~ 30000
}

/** 线扫参数 */
export interface LineScanParams {
  axis: 'X' | 'Y'     // 扫描方向轴
  start: number       // 起点坐标 (mm)，沿扫描轴方向
  end: number         // 终点坐标 (mm)，沿扫描轴方向
  step: number        // 步长 (mm)，最小 0.1
  speed: number       // 移动速度 (mm/s)，范围 1 ~ 100
  z: number           // 固定 Z 高度 (mm)
  fixedAxisValue?: number  // 非扫描轴的固定坐标 (mm)，默认使用当前位置
}

/** 面扫参数 */
export interface AreaScanParams {
  x0: number          // 起始 X 坐标 (mm)
  y0: number          // 起始 Y 坐标 (mm)
  width: number       // 区域宽度 (mm)，沿 X 方向
  height: number      // 区域高度 (mm)，沿 Y 方向
  stepX: number       // X 方向步长 (mm)，最小 0.1
  stepY: number       // Y 方向步长 (mm)，最小 0.1
  speed: number       // 移动速度 (mm/s)，范围 1 ~ 100
  pathMode: AreaPathMode  // 路径模式：蛇形 / 单向
  z: number           // 固定 Z 高度 (mm)
}

/** 扫描参数联合类型（用于参数校验和传递） */
export type ScanParams = PointScanParams | LineScanParams | AreaScanParams

// ─── 扫描任务与运行时状态 ───

/** 扫描任务定义（由 scanPlanner 生成，发送给 MCU 执行） */
export interface ScanTask {
  id: string          // 任务唯一标识
  mode: ScanMode      // 扫描模式
  params: ScanParams  // 模式对应的参数
  totalPoints: number // 规划的总采集点数
  createdAt: number   // 任务创建时间戳 (Date.now())
}

/** 扫描引擎状态枚举 */
export enum ScanEngineState {
  IDLE      = 'idle',       // 空闲，等待开始
  PLANNING  = 'planning',   // 正在规划路径（瞬时状态）
  RUNNING   = 'running',    // 扫描执行中
  PAUSED    = 'paused',     // 已暂停
  COMPLETED = 'completed',  // 正常完成
  ABORTED   = 'aborted',    // 被用户中止
  ERROR     = 'error',      // 发生错误
}

/** 参数校验结果 */
export interface ValidationResult {
  valid: boolean       // 是否通过校验
  errors: string[]     // 错误信息列表（每个字段一条）
}

/** 扫描引擎运行时状态（响应式对象，驱动 UI 更新） */
export interface ScanRuntime {
  state: ScanEngineState            // 当前状态
  task: ScanTask | null             // 当前任务（IDLE 时为 null）
  collectedPoints: ScanDataPoint[]  // 已采集的数据点数组
  currentPointIndex: number         // 当前正在执行/最近完成的点序号
  startedAt: number | null          // 开始时间戳 (Date.now())
  elapsedMs: number                 // 已用时间 (ms)
  estimatedRemainingMs: number      // 预估剩余时间 (ms)
  pointsPerSecond: number           // 平均采集速率（点/秒）
  error: string | null              // 错误信息（ERROR 状态时非空）
}

// ─── MCU 回传数据帧类型（用于 deviceBridge 解析后类型标注）───

/** scan_start 帧 */
export interface ScanStartFrame {
  type: 'scan_start'
  mode: string
  total_points: number
}

/** scan_data 帧 */
export interface ScanDataFrame {
  type: 'scan_data'
  idx: number
  x: number
  y: number
  z: number
  ch1: number
  ch2: number
  ch3: number
}

/** scan_progress 帧 */
export interface ScanProgressFrame {
  type: 'scan_progress'
  done: number
  total: number
  x: number
  y: number
  z: number
}

/** scan_complete 帧 */
export interface ScanCompleteFrame {
  type: 'scan_complete'
  total: number
  elapsed_ms: number
}

/** scan_paused 帧 */
export interface ScanPausedFrame {
  type: 'scan_paused'
  at_point: number
}

/** scan_aborted 帧 */
export interface ScanAbortedFrame {
  type: 'scan_aborted'
  at_point: number
}

/** scan_error 帧 */
export interface ScanErrorFrame {
  type: 'scan_error'
  code: number
  msg: string
}

/** 所有扫描响应帧的联合类型 */
export type ScanResponseFrame =
  | ScanStartFrame
  | ScanDataFrame
  | ScanProgressFrame
  | ScanCompleteFrame
  | ScanPausedFrame
  | ScanAbortedFrame
  | ScanErrorFrame
