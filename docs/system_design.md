# 三维磁探伤扫描台 — 自动扫描系统架构设计

> **架构师**：高见远 (Bob)  
> **版本**：v1.0  
> **日期**：2025-07-15

---

## 目录

1. [通信协议扩展](#1-通信协议扩展)
2. [文件清单](#2-文件清单)
3. [数据结构定义](#3-数据结构定义)
4. [核心流程 — 面扫完整时序](#4-核心流程--面扫完整时序)
5. [任务列表](#5-任务列表)
6. [共享知识](#6-共享知识)
7. [任务依赖图](#7-任务依赖图)

---

## 1. 通信协议扩展

### 1.1 电机—坐标系映射

| 电机 | 物理轴 | 运动方向 | 行程 | 步进分辨率（设计常量） |
|------|--------|----------|------|------------------------|
| M1 | X 轴 | 沿扫描台长边水平移动 | 0 ~ 300 mm | `STEPS_PER_MM_X = 80`（可调） |
| M2 | Y 轴 | 垂直 X 轴水平移动 | 0 ~ 100 mm | `STEPS_PER_MM_Y = 80`（可调） |
| M3 | Z 轴 | 传感器提离高度 | 0.1 ~ 10 mm | `STEPS_PER_MM_Z = 400`（可调） |

> **说明**：`STEPS_PER_MM` 取决于丝杆导程和细分设置。以 1.8° 步进电机、16 细分（3200 步/圈）、导程 4mm 的丝杆为例：3200/4 = 800 步/mm。此处暂设 80 步/mm 作为开发占位值，实际部署前需校准。

### 1.2 新指令总表

#### 上位机 → 下位机（PC → MCU）

| 指令名 | 格式 | 方向 | 说明 |
|--------|------|------|------|
| `SCAN_POINT` | `SCAN_POINT <X> <Y> <Z> <DWELL>` | PC→MCU | 点扫：移动到 (X,Y,Z)，停留 DWELL 毫秒后采集，完成后自动上报 |
| `SCAN_LINE` | `SCAN_LINE <AXIS> <START> <END> <STEP> <SPEED> <Z>` | PC→MCU | 线扫：沿 AXIS(X/Y) 从 START→END，步长 STEP(mm)，速度 SPEED(mm/s)，固定 Z 高度 |
| `SCAN_AREA` | `SCAN_AREA <X0> <Y0> <W> <H> <STEPX> <STEPY> <SPEED> <MODE> <Z>` | PC→MCU | 面扫：从 (X0,Y0) 起始，区域 W×H，X/Y 步长，MODE=0 蛇形/1 单向，Z 固定值 |
| `SCAN_ABORT` | `SCAN_ABORT` | PC→MCU | 紧急中止当前扫描，所有电机停止并锁轴 |
| `SCAN_PAUSE` | `SCAN_PAUSE` | PC→MCU | 暂停当前扫描（完成当前点后暂停，电机锁轴） |
| `SCAN_RESUME` | `SCAN_RESUME` | PC→MCU | 从暂停点恢复扫描 |
| `HOME` | `HOME` | PC→MCU | 三轴归零（依次回原点，需限位开关配合；当前版本以当前位置软归零） |
| `SET_ZERO` | `SET_ZERO` | PC→MCU | 将当前实际位置设为坐标原点 (0,0,0) |
| `MOVE_TO` | `MOVE_TO <X> <Y> <Z>` | PC→MCU | 手动移动到指定坐标（不采集），用于预定位/调试 |

#### 下位机 → 上位机（MCU → PC）

| 响应类型 | JSON 格式 | 方向 | 说明 |
|----------|-----------|------|------|
| 命令确认 | `{"type":"ack","cmd":"...","status":"ok"}` | MCU→PC | 命令已接收并开始执行 |
| 命令拒绝 | `{"type":"ack","cmd":"...","status":"error","msg":"..."}` | MCU→PC | 参数非法或设备忙 |
| 扫描开始 | `{"type":"scan_start","mode":"point/line/area","total_points":N}` | MCU→PC | 扫描任务已开始，总点数 N |
| 扫描进度 | `{"type":"scan_progress","done":N,"total":M,"x":1.2,"y":3.4,"z":1.0}`| MCU→PC | 每完成一个采集点后推送，含当前位置 |
| 采集数据 | `{"type":"scan_data","idx":N,"x":1.2,"y":3.4,"z":1.0,"ch1":0.12,"ch2":-0.34,"ch3":0.56}` | MCU→PC | 单个采集点的 TMR 三通道数据 + 坐标 |
| 扫描完成 | `{"type":"scan_complete","total":N,"elapsed_ms":45000}` | MCU→PC | 全部采集点完成 |
| 扫描暂停 | `{"type":"scan_paused","at_point":N}` | MCU→PC | 已在第 N 个点暂停 |
| 扫描中止 | `{"type":"scan_aborted","at_point":N}` | MCU→PC | 扫描已被中止 |
| 移动到位 | `{"type":"move_done","x":...,"y":...,"z":...}` | MCU→PC | MOVE_TO 完成 |
| 错误报告 | `{"type":"scan_error","code":1,"msg":"motor stall"}` | MCU→PC | 扫描过程中发生错误 |

### 1.3 与现有协议的兼容设计

- 所有新增指令沿用现有 `\r\n` 分隔 + JSON 响应的模式
- `SCAN_*` 指令通过 BLE 主特征（`beb5483e-...26a8`）收发，与原 `M1/M2/M3` 命令共享同一通道
- 扫描进度和采集数据帧通过主特征 NOTIFY 推送（替代当前模拟的 `bleNotifyStatus`）
- TMR 传感器流仍通过独立 TMR 特征（`d1a2b3c4-...9abc`）持续推送，不受扫描状态影响
- 原有的 `STATUS`、`HELP`、`M1/M2/M3 LOCK/UNLOCK` 等手动命令完全保留，不受影响

---

## 2. 文件清单

### 2.1 上位机（Vue3 Web 应用）

| 路径 | 操作 | 用途 |
|------|------|------|
| `src/core/scanTypes.ts` | **新增** | 所有扫描相关的 TypeScript 类型定义（ScanPoint, ScanTask, ScanState, ScanResult） |
| `src/core/scanPlanner.ts` | **新增** | 路径规划算法：根据扫描参数生成路径点列表；验证参数合法性 |
| `src/core/scanEngine.ts` | **新增** | 扫描执行状态机：管理 idle→planning→running→paused→completed/aborted 全生命周期；逐点下发→等待确认→存储数据的闭环逻辑 |
| `src/components/PanelScanControl.vue` | **新增** | 扫描执行控制面板 UI：开始/暂停/恢复/中止按钮、进度条、剩余时间估算、当前点坐标显示 |
| `src/components/PanelScanParams.vue` | **修改** | 扩展三种扫描模式的专属参数输入（点扫：X/Y/Z/Dwell；线扫：轴向/起止/步长/速度/Z；面扫：区域/步长XY/速度/路径模式/Z策略） |
| `src/deviceBridge.js` | **修改** | 新增 `sendScanCommand()` 方法（封装所有 SCAN_* 指令）；新增 `onScanProgress` / `onScanData` / `onScanComplete` 回调注册机制；扩展 `_parseFrame()` 解析 scan_* 类型 JSON |
| `src/App.vue` | **修改** | 集成 scanEngine：连接扫描控制组件、将扫描数据路由到可视化面板（热力图/信号图）、连接状态切换时自动中止扫描 |

### 2.2 下位机（ESP32-S3 固件）

| 路径 | 操作 | 用途 |
|------|------|------|
| `src/scanner.h` | **新增** | 扫描模块头文件：ScanState 枚举、scanTask 结构体、路径生成/状态机函数声明 |
| `src/scanner.cpp` | **新增** | 扫描模块实现：坐标→步数转换、路径点生成器（点扫/线扫/面扫）、非阻塞扫描状态机、采集触发与上报 |
| `src/main.cpp` | **修改** | `processSerialCommand()` 新增 SCAN_* / MOVE_TO / HOME / SET_ZERO 命令分支；`loop()` 中集成 `scanner_tick()` 非阻塞调用；`setup()` 初始化扫描模块 |
| `src/BLE.h` | **不需修改** | 现有接口已足够（BLE_sendStr / BLE_sendTMR / BLE_receiveAndReturnData） |
| `src/BLE.cpp` | **不需修改** | 双特征架构已支持扫描协议帧的收发 |

---

## 3. 数据结构定义

### 3.1 TypeScript（上位机）

```typescript
// ═══════════════════════════════════════════════
//  src/core/scanTypes.ts
// ═══════════════════════════════════════════════

/** 单个路径点（规划阶段） */
interface ScanWaypoint {
  index: number          // 采集序号，从 0 开始
  x: number              // X 坐标 (mm)
  y: number              // Y 坐标 (mm)
  z: number              // Z 高度 (mm)
  dwellMs: number        // 到位后停留时间 (ms)，默认 300
}

/** 单点采集结果（从 MCU 回传） */
interface ScanDataPoint {
  index: number
  x: number; y: number; z: number
  ch1: number            // TMR 通道 1 (mV)
  ch2: number            // TMR 通道 2 (mV)
  ch3: number            // TMR 通道 3 (mV)
  timestamp: number      // 采集时刻 (ms, 相对扫描开始)
}

/** 扫描模式枚举 */
type ScanMode = 'point' | 'line' | 'area'

/** 面扫路径模式 */
type AreaPathMode = 'serpentine'   // 蛇形（往返）
                  | 'unidirectional' // 单向（每行回到起点侧）

// ═══ 扫描参数（按模式） ═══

interface PointScanParams {
  x: number; y: number; z: number
  dwellMs: number        // 停留时间 500~10000 ms
}

interface LineScanParams {
  axis: 'X' | 'Y'        // 扫描方向
  start: number           // 起点 (mm)
  end: number             // 终点 (mm)
  step: number            // 步长 (mm)，最小 0.1
  speed: number           // 扫描速度 (mm/s)
  z: number               // 固定 Z 高度 (mm)
}

interface AreaScanParams {
  x0: number; y0: number  // 起始角坐标 (mm)
  width: number; height: number  // 区域尺寸 (mm)
  stepX: number; stepY: number   // X/Y 步长 (mm)
  speed: number           // 扫描速度 (mm/s)
  pathMode: AreaPathMode  // 路径模式
  z: number               // 固定 Z 高度 (mm)
}

/** 扫描任务定义（发送给 MCU 的命令参数） */
interface ScanTask {
  id: string              // 任务唯一 ID (UUID)
  mode: ScanMode
  params: PointScanParams | LineScanParams | AreaScanParams
  totalPoints: number     // 规划的总采集点数
  createdAt: number       // 任务创建时间戳
}

// ═══ 扫描状态机 ═══

enum ScanEngineState {
  IDLE       = 'idle',
  PLANNING   = 'planning',    // 正在生成路径点
  RUNNING    = 'running',     // 正在执行扫描
  PAUSED     = 'paused',      // 已暂停
  COMPLETED  = 'completed',   // 正常完成
  ABORTED    = 'aborted',     // 被中止
  ERROR      = 'error',       // 发生错误
}

/** 扫描引擎运行时状态 */
interface ScanRuntime {
  state: ScanEngineState
  task: ScanTask | null
  collectedPoints: ScanDataPoint[]    // 已采集的数据点
  currentPointIndex: number            // 当前正在执行的点序号
  startedAt: number | null             // 开始时间戳
  elapsedMs: number                    // 已用时间
  estimatedRemainingMs: number         // 预估剩余时间
  error: string | null
}
```

### 3.2 C++（下位机）

```cpp
// ═══════════════════════════════════════════════
//  src/scanner.h
// ═══════════════════════════════════════════════

// 步数/毫米转换常量（需根据实际机械结构校准）
#define STEPS_PER_MM_X   80.0f    // X 轴：80 步/mm
#define STEPS_PER_MM_Y   80.0f    // Y 轴：80 步/mm
#define STEPS_PER_MM_Z   400.0f   // Z 轴：400 步/mm（提离精度要求高）

// 坐标范围限制
#define X_MAX_MM         300.0f
#define Y_MAX_MM         100.0f
#define Z_MAX_MM         10.0f
#define Z_MIN_MM         0.1f

enum ScanState {
  SCAN_IDLE,
  SCAN_MOVING,        // 正在向目标点移动
  SCAN_DWELLING,      // 到位后停留等待稳定
  SCAN_ACQUIRING,     // 正在采集传感器数据
  SCAN_NEXT_POINT,    // 计算下一点
  SCAN_PAUSED,        // 用户暂停
  SCAN_COMPLETED,     // 扫描正常完成
  SCAN_ABORTED        // 扫描被中止
};

enum ScanMode {
  MODE_POINT,
  MODE_LINE,
  MODE_AREA
};

enum AreaPathMode {
  PATH_SERPENTINE,      // 蛇形
  PATH_UNIDIRECTIONAL   // 单向
};

struct ScanTask {
  ScanMode mode;
  ScanState state;
  
  // 点扫参数
  float   pointX, pointY, pointZ;
  int     dwellMs;
  
  // 线扫参数
  char    lineAxis;       // 'X' 或 'Y'
  float   lineStart, lineEnd, lineStep, lineSpeed, lineZ;
  
  // 面扫参数
  float   areaX0, areaY0, areaW, areaH;
  float   areaStepX, areaStepY, areaSpeed, areaZ;
  AreaPathMode areaPathMode;
  
  // 运行时状态
  long    totalPoints;          // 总采集点数
  long    currentPointIndex;    // 当前点序号 (0-based)
  float   currentX, currentY, currentZ;  // 当前目标坐标
  float   homeX, homeY, homeZ;  // 原点坐标（SET_ZERO 设定）
  unsigned long scanStartTime;  // 扫描开始时刻
  unsigned long dwellStartTime; // 停留开始时刻
  
  // 路径生成器内部状态
  int     areaRow;        // 当前行号 (0-based)
  int     areaCol;        // 当前列号 (0-based)
  int     areaRows;       // 总行数
  int     areaCols;       // 总列数
  bool    areaRowReverse; // 当前行是否反向（蛇形）
};

// 函数声明
void scanner_init();
void scanner_tick();
void scanner_start_point(float x, float y, float z, int dwellMs);
void scanner_start_line(char axis, float start, float end, float step, float speed, float z);
void scanner_start_area(float x0, float y0, float w, float h, float stepX, float stepY, float speed, int pathMode, float z);
void scanner_abort();
void scanner_pause();
void scanner_resume();
void scanner_move_to(float x, float y, float z);
void scanner_set_zero();
void scanner_home();
bool scanner_is_busy();
ScanState scanner_get_state();
long scanner_point_index();
long scanner_total_points();
```

---

## 4. 核心流程 — 面扫完整时序

下图为面扫模式从用户点击"开始扫描"到扫描完成的完整调用链。

> **交互模型**：上位机发 `SCAN_AREA` 一行参数 → 下位机内部生成路径并自主执行 → 每完成一个采集点推送 `scan_data` → 上位机实时接收并渲染。

```
┌─用户──────┐   ┌─上位机(Vue3)──────────────────────────────────┐   ┌─下位机(ESP32-S3)───────────────────────────┐
│           │   │  App.vue  scanEngine.ts  deviceBridge.js       │   │  main.cpp  scanner.cpp  Motor/BLE/TMR      │
│ 设置面扫  │   │                                                 │   │                                              │
│ 参数并点  │   │                                                 │   │                                              │
│ "开始"    │   │                                                 │   │                                              │
│ ──────────┤   │                                                 │   │                                              │
│           │──>│ onStartScan(params)                             │   │                                              │
│           │   │   │                                             │   │                                              │
│           │   │   │ scanEngine.start(areaParams)                │   │                                              │
│           │   │   │   state → PLANNING                          │   │                                              │
│           │   │   │   │                                         │   │                                              │
│           │   │   │   │ scanPlanner.planArea(...)               │   │                                              │
│           │   │   │   │   → 校验参数合法性                      │   │                                              │
│           │   │   │   │   → 计算 totalPoints                   │   │                                              │
│           │   │   │   │   → 生成 taskId                         │   │                                              │
│           │   │   │   │                                         │   │                                              │
│           │   │   │   │ sendScanCommand("SCAN_AREA 0 0 200 80  │   │                                              │
│           │   │   │   │   0.5 0.5 20 0 1.0")                   │   │                                              │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │           │ bleSendCommand(cmd)         │   │                                              │
│           │   │   │   │           │──────BLE WRITE──────────────>│──>│ BLE_receiveAndReturnData()                  │
│           │   │   │   │           │                             │   │   processSerialCommand("SCAN_AREA ...") →   │
│           │   │   │   │           │                             │   │   scanner_start_area(0,0,200,80,0.5,0.5,20,0,1.0)
│           │   │   │   │           │                             │   │     → 设置 scanTask 结构体                   │
│           │   │   │   │           │                             │   │     → 计算 totalPoints = 64000              │
│           │   │   │   │           │                             │   │     → state = SCAN_MOVING                   │
│           │   │   │   │           │                             │   │     → 启动 M1→X 移动至第一点                │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │           │<───BLE NOTIFY───────────────│───│ bleNotify: {"type":"ack","cmd":"SCAN_AREA... │
│           │   │   │   │           │                             │   │   ","status":"ok"}                          │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │           │<───BLE NOTIFY───────────────│───│ bleNotify: {"type":"scan_start",             │
│           │   │   │   │           │                             │   │   "mode":"area","total_points":64000}        │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │   _parseFrame → onScanStart回调         │   │                                              │
│           │   │   │   │   state → RUNNING                       │   │                                              │
│           │   │   │   │                                         │   │                                              │
│           │   │   │   │           │                             │   │  ═══ 扫描主循环 (scanner_tick, 非阻塞) ═══  │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │           │                             │   │  [SCAN_MOVING]                               │
│           │   │   │   │           │                             │   │    runMotorPulse(motor1/2/3) — 非阻塞脉冲    │
│           │   │   │   │           │                             │   │    检查 motor1/2/3 是否都停止                │
│           │   │   │   │           │                             │   │    → 到位 → state = SCAN_DWELLING            │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │           │                             │   │  [SCAN_DWELLING]                             │
│           │   │   │   │           │                             │   │    millis()-dwellStartTime >= dwellMs?       │
│           │   │   │   │           │                             │   │    → 稳定 → state = SCAN_ACQUIRING           │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │           │                             │   │  [SCAN_ACQUIRING]                            │
│           │   │   │   │           │                             │   │    tmrReadAndSend() — 读 ADS1115 ×3 通道     │
│           │   │   │   │           │                             │   │    组装 scan_data JSON                       │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │           │<───BLE NOTIFY───────────────│───│ {"type":"scan_data","idx":0,"x":0.0,"y":0.0, │
│           │   │   │   │           │                             │   │  "z":1.0,"ch1":1.23,"ch2":-0.45,"ch3":2.10} │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │   _parseFrame → onScanData回调          │   │                                              │
│           │   │   │   │   push 到 collectedPoints[]              │   │                                              │
│           │   │   │   │   更新热力图/信号图                      │   │                                              │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │           │<───BLE NOTIFY───────────────│───│ {"type":"scan_progress","done":1,            │
│           │   │   │   │           │                             │   │  "total":64000,"x":0.0,"y":0.0,"z":1.0}     │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │   onScanProgress → 更新进度条           │   │                                              │
│           │   │   │   │           │                             │   │                                              │
│           │   │   │   │           │                             │   │  [SCAN_NEXT_POINT]                           │
│           │   │   │   │           │                             │   │    计算下一点坐标（蛇形/单向路径）            │
│           │   │   │   │           │                             │   │    坐标→步数转换 → startMotor()             │
│           │   │   │   │           │                             │   │    state = SCAN_MOVING                       │
│           │   │   │   │           │                             │   │                                              │
│           │   │   ...  循环 64000 次 ...                        │   │                                              │
│           │   │                                                 │   │                                              │
│           │   │           │<───BLE NOTIFY───────────────│───│ {"type":"scan_complete","total":64000,        │
│           │   │           │                             │   │  "elapsed_ms":2145000}                       │
│           │   │           │                             │   │                                              │
│           │   │   onScanComplete → state = COMPLETED    │   │   state = SCAN_COMPLETED                     │
│           │   │   触发自动保存                           │   │                                              │
│           │<──│ 扫描完成提示                             │   │                                              │
│           │   │                                         │   │                                              │
└───────────┘   └─────────────────────────────────────────┘   └──────────────────────────────────────────────┘
```

### 4.1 流程要点

1. **上位机只发送一行参数**，不下发逐点坐标。路径生成在下位机完成，避免大数据量 BLE 传输。
2. **下位机非阻塞执行**：`scanner_tick()` 在 `loop()` 中每帧调用，与现有电机脉冲系统无缝融合。
3. **逐点上报**：每个采集点完成后立即推送 `scan_data`，上位机实时渲染热力图和信号曲线。
4. **暂停/恢复**：`SCAN_PAUSE` 在当前点采集完成后挂起；`SCAN_RESUME` 从中断点继续，不影响已采集数据。
5. **异常中止**：`SCAN_ABORT` 立即停止电机并锁轴，上位机保留已采集的部分数据。

---

## 5. 任务列表

### 5.1 所需依赖包

```
# 上位机 — 无需新增第三方包，现有 Vue3 + ECharts 即可
# 下位机 — 无需新增库，现有 Arduino + BLE + ADS1115 + U8g2 即可
```

> 上下位机均基于已有框架扩展，零额外依赖。

### 5.2 实现任务（共 5 个）

| 任务 ID | 任务名称 | 涉及文件 | 依赖 | 优先级 |
|---------|----------|----------|------|--------|
| **T01** | 项目基础设施 — 类型定义 + 通信层扩展 | `src/core/scanTypes.ts`(新), `src/deviceBridge.js`(改), `src/components/PanelScanParams.vue`(改) | 无 | P0 |
| **T02** | 下位机扫描模块 — 坐标系统 + 状态机 + 指令解析 | `src/scanner.h`(新), `src/scanner.cpp`(新), `src/main.cpp`(改) | 无 | P0 |
| **T03** | 上位机扫描引擎 — 路径规划 + 状态管理 | `src/core/scanPlanner.ts`(新), `src/core/scanEngine.ts`(新) | T01 | P0 |
| **T04** | 扫描控制 UI — 操作面板 + 进度可视化 | `src/components/PanelScanControl.vue`(新), `src/App.vue`(改) | T01, T03 | P1 |
| **T05** | 端到端联调 — 命令闭环 + 数据链路验证 | `src/deviceBridge.js`(改), `src/scanner.cpp`(改), `src/main.cpp`(改) | T02, T03, T04 | P1 |

### 5.3 各任务详细说明

---

#### T01：项目基础设施 — 类型定义 + 通信层扩展

**目标**：建立上位机的类型系统、扩展 BLE 通信层以支持扫描协议帧、扩展参数面板支持真实扫描参数。

**具体工作**：

1. **`src/core/scanTypes.ts`（新建）**
   - 定义 `ScanWaypoint`、`ScanDataPoint`、`ScanMode`、`AreaPathMode` 等接口
   - 定义 `PointScanParams`、`LineScanParams`、`AreaScanParams`
   - 定义 `ScanTask`、`ScanRuntime`、`ScanEngineState` 枚举
   - 导出所有类型

2. **`src/deviceBridge.js`（修改）**
   - 在 `useDevice()` 返回值中新增方法：
     - `sendScanCommand(cmd: string)` — 封装 `bleSendCommand`，自动添加 `\r\n`
     - `onScanData(callback)` — 注册 scan_data 回调
     - `onScanProgress(callback)` — 注册 scan_progress 回调
     - `onScanComplete(callback)` — 注册 scan_complete 回调
     - `onScanError(callback)` — 注册 scan_error 回调
   - 扩展 `_parseFrame()`：识别 `"type":"scan_"` 开头的 JSON，路由到对应回调
   - 新增 `_scanCallbacks` 对象管理回调注册

3. **`src/components/PanelScanParams.vue`（修改）**
   - 扩展 `MODES` 的联动参数：
     - 点扫模式：新增 `pointX`、`pointY`、`pointZ`、`dwellMs` 输入
     - 线扫模式：新增 `lineAxis`（X/Y 下拉）、`lineStart`、`lineEnd`、`lineStep`、`lineSpeed`、`lineZ`
     - 面扫模式：新增 `areaX0`、`areaY0`、`areaW`、`areaH`、`areaStepX`、`areaStepY`、`areaSpeed`、`areaPathMode`（蛇形/单向下拉）、`areaZ`
   - emit 新增 `start-scan` 事件，携带完整的模式+参数对象

---

#### T02：下位机扫描模块 — 坐标系统 + 状态机 + 指令解析

**目标**：在 ESP32-S3 固件中实现坐标系统、扫描状态机、路径生成器，使其能自主执行完整扫描序列。

**具体工作**：

1. **`src/scanner.h`（新建）**
   - 定义 `STEPS_PER_MM_X/Y/Z` 常量及行程限制
   - 定义 `ScanState` 枚举（IDLE/MOVING/DWELLING/ACQUIRING/NEXT_POINT/PAUSED/COMPLETED/ABORTED）
   - 定义 `ScanMode`、`AreaPathMode` 枚举
   - 定义 `ScanTask` 结构体（包含所有扫描参数 + 运行时状态）
   - 声明所有扫描 API 函数

2. **`src/scanner.cpp`（新建）**
   - **坐标转换**：`mm_to_steps_x/y/z(mm)` 和 `steps_to_mm_x/y/z(steps)` 宏/内联函数
   - **当前位置跟踪**：`currentPosX/Y/Z` 全局变量，每次 `startMotor` 后更新预期位置
   - **路径生成**：
     - `_scanner_next_point()` — 根据 scanTask 参数计算下一点坐标
     - 面扫蛇形：偶数行正序，奇数行反序
     - 面扫单向：每行从 X0 开始
   - **状态机**：`scanner_tick()` 函数，在 loop() 中每帧调用
     - `SCAN_MOVING`：检查三电机是否都停止（`!motor1.running && !motor2.running && !motor3.running`）→ `SCAN_DWELLING`
     - `SCAN_DWELLING`：检查停留时间是否到 → `SCAN_ACQUIRING`
     - `SCAN_ACQUIRING`：调用 `tmrReadAndSend()` 的读数 → 组装 `scan_data` JSON → `BLE_sendStr()` → 组装 `scan_progress` JSON → `BLE_sendStr()` → `SCAN_NEXT_POINT`
     - `SCAN_NEXT_POINT`：调用 `_scanner_next_point()` → 若还有下一点则 `startMotor` 三轴 → `SCAN_MOVING`；若无则 `SCAN_COMPLETED`
   - **scan_start/complete 通知**：在开始和结束时各发送一次 JSON

3. **`src/main.cpp`（修改）**
   - `#include "scanner.h"`
   - `processSerialCommand()` 中新增命令分支：
     - `SCAN_POINT X Y Z DWELL` → `scanner_start_point(...)`
     - `SCAN_LINE AXIS START END STEP SPEED Z` → `scanner_start_line(...)`
     - `SCAN_AREA X0 Y0 W H STEPX STEPY SPEED MODE Z` → `scanner_start_area(...)`
     - `SCAN_ABORT` → `scanner_abort()`
     - `SCAN_PAUSE` → `scanner_pause()`
     - `SCAN_RESUME` → `scanner_resume()`
     - `MOVE_TO X Y Z` → `scanner_move_to(...)`
     - `SET_ZERO` → `scanner_set_zero()`
     - `HOME` → `scanner_home()`
   - `loop()` 中：在电机脉冲输出之后追加 `scanner_tick()`
   - 保留所有原有 `M1/M2/M3` 命令不变

---

#### T03：上位机扫描引擎 — 路径规划 + 状态管理

**目标**：实现前端扫描状态机，管理扫描全生命周期，连接 UI 与通信层。

**具体工作**：

1. **`src/core/scanPlanner.ts`（新建）**
   - `planPointScan(params: PointScanParams): ScanTask` — 生成单点扫描任务
   - `planLineScan(params: LineScanParams): ScanTask` — 计算 totalPoints = ceil(|end-start|/step) + 1
   - `planAreaScan(params: AreaScanParams): ScanTask` — 计算 totalPoints = cols × rows
   - `validateParams(mode, params): {valid: boolean, errors: string[]}` — 参数合法性校验
   - `generateScanCommand(task: ScanTask): string` — 将 ScanTask 转为 MCU 指令字符串

2. **`src/core/scanEngine.ts`（新建）**
   - 基于 `ScanRuntime` 实现响应式状态机
   - `start(params, deviceBridge)` — 规划 → 发送命令 → 进入 RUNNING
   - `pause()` — 发送 SCAN_PAUSE
   - `resume()` — 发送 SCAN_RESUME
   - `abort()` — 发送 SCAN_ABORT，保留已采集数据
   - `reset()` — 回到 IDLE，清空数据
   - 内部注册 deviceBridge 的扫描回调，自动更新 `collectedPoints`
   - 自动计算 `estimatedRemainingMs`（基于平均单点耗时 × 剩余点数）
   - 导出 Vue Composable：`useScanEngine()`

---

#### T04：扫描控制 UI — 操作面板 + 进度可视化

**目标**：提供用户操作扫描的完整界面和实时进度反馈。

**具体工作**：

1. **`src/components/PanelScanControl.vue`（新建）**
   - 显示当前扫描模式、任务信息（总点数/已采集/剩余时间）
   - 进度条：`<progress>` 元素，颜色从蓝→绿渐变
   - 按钮组：
     - 开始扫描（仅 IDLE 时可用）
     - 暂停（RUNNING 时）→ 变为"继续"
     - 中止（RUNNING/PAUSED 时，红色，二次确认）
   - 实时显示：当前坐标 (X, Y, Z)、采集速率（点/秒）
   - 状态指示灯：空闲○ / 运行●绿色 / 暂停⏸黄色 / 完成✓

2. **`src/App.vue`（修改）**
   - 引入 `useScanEngine()` 和 `PanelScanControl`
   - 在左栏 `PanelScanParams` 下方新增 `PanelScanControl` 组件
   - `onParamsApply` 扩展：应用参数时同时更新 scanEngine 的参数缓存
   - 在 `tick()` 循环中：已连接模式下，scanEngine 的 `collectedPoints` 增量更新热力图数据
   - `clearSimulationData()` 扩展：连接断开时调用 `scanEngine.reset()`
   - 数据保存 `doSaveRecord()` 扩展：保存时附带扫描数据点（若存在）
   - 新增事件：`onStartScan(params)` → 调用 `scanEngine.start(params, device)`

---

#### T05：端到端联调 — 命令闭环 + 数据链路验证

**目标**：验证上位机→下位机的完整扫描闭环，修复集成问题。

**具体工作**：

1. **`src/deviceBridge.js`（修改）**
   - 增加扫描帧的 BLE 发送确认与超时重试（3s 无 ack 则提示）
   - 增加 `_parseFrame` 对 `scan_error` 帧的处理，提取错误码和消息
   - 确保 `scan_data` 帧被正确解析并设置到 `state.lastScanData`

2. **`src/scanner.cpp`（修改）**
   - 调试坐标转换精度：验证 `STEPS_PER_MM` 值与实际移动距离的匹配度
   - 增加看门狗保护：扫描中若电机卡死超时（如 10s 未到位），自动 abort 并上报错误
   - 优化采集时序：确保电机停稳后再读传感器（dwell 时间可配置）

3. **`src/main.cpp`（修改）**
   - 确保 `scanner_tick()` 在 `loop()` 中的执行优先级正确（不阻塞 TMR 流和 BLE 命令接收）
   - 测试 BLE 带宽：验证 scan_data 帧不丢包、不阻塞

4. **联调测试用例**：
   - 点扫：输入 (50, 40, 1.5, 2000) → 验证电机移动到位、停留 2s、收到 1 个 scan_data 帧
   - 线扫：X 轴 0→200, step=5, speed=20 → 验证收到 41 个帧，坐标递增正确
   - 面扫：50×30mm 区域, step=5mm, 蛇形 → 验证路径方向交替、帧数正确
   - 暂停/恢复：面扫中途暂停 → 等候 5s → 恢复 → 验证总帧数不变
   - 中止：面扫中途中止 → 验证电机停转、已采集数据保留

---

## 6. 共享知识

### 6.1 跨模块约定

```
- 所有 BLE 数据帧统一以 \r\n 分隔（与现有协议一致）
- JSON 帧使用 "type" 字段区分消息类别（ack / scan_start / scan_progress / scan_data / scan_complete / scan_paused / scan_aborted / scan_error / move_done）
- 坐标单位：mm，保留 1 位小数
- TMR 数据单位：mV，保留 2 位小数
- 时间单位：ms（毫秒），使用 unsigned long（millis() / Date.now()）
- 点序号 index 从 0 开始
- 扫描状态常量：SCAN_IDLE=0, SCAN_MOVING=1, SCAN_DWELLING=2, SCAN_ACQUIRING=3, SCAN_NEXT_POINT=4, SCAN_PAUSED=5, SCAN_COMPLETED=6, SCAN_ABORTED=7
- 面扫路径模式：MODE=0 蛇形，MODE=1 单向
```

### 6.2 关键设计决策

| 决策点 | 选择 | 理由 |
|--------|------|------|
| 路径规划在哪里 | **下位机** | 上位机只发参数一行，避免 BLE 传输数万点坐标的带宽问题 |
| 采集触发方式 | **下位机自主** | 到位→停留→采集→上报全自动，上位机只监听，延迟最小 |
| 多轴同步运动 | **非阻塞独立脉冲** | 复用现有 `runMotorPulse()` 机制，三轴可同时移动 |
| 暂停粒度 | **点级暂停** | 完成当前点后再暂停，保证数据完整性 |
| 坐标系原点 | **SET_ZERO 软归零** | 操作前手动对位后设原点，无需机械限位开关 |

### 6.3 上位机—下位机命令字符串对照

```
上位机 sendScanCommand() 发出的字符串       下位机 processSerialCommand() 解析

"SCAN_POINT 50 40 1.5 2000"                → scanner_start_point(50, 40, 1.5, 2000)
"SCAN_LINE X 0 200 0.5 20 1.0"             → scanner_start_line('X', 0, 200, 0.5, 20, 1.0)
"SCAN_AREA 0 0 200 80 0.5 0.5 20 0 1.0"    → scanner_start_area(0, 0, 200, 80, 0.5, 0.5, 20, 0, 1.0)
"SCAN_ABORT"                                → scanner_abort()
"SCAN_PAUSE"                                → scanner_pause()
"SCAN_RESUME"                               → scanner_resume()
"MOVE_TO 100 50 2.0"                        → scanner_move_to(100, 50, 2.0)
"SET_ZERO"                                  → scanner_set_zero()
"HOME"                                      → scanner_home()
```

---

## 7. 任务依赖图

```mermaid
graph TD
    T01["T01: 基础设施<br/>类型定义 + 通信层扩展 + 参数面板修改"]
    T02["T02: 下位机扫描模块<br/>坐标系统 + 状态机 + 指令解析"]
    T03["T03: 上位机扫描引擎<br/>路径规划 + 状态管理"]
    T04["T04: 扫描控制 UI<br/>操作面板 + 进度可视化"]
    T05["T05: 端到端联调<br/>命令闭环 + 数据链路验证"]

    T03 --> T01
    T04 --> T01
    T04 --> T03
    T05 --> T02
    T05 --> T03
    T05 --> T04
```

> **并行策略**：T01 和 T02 无依赖，可同时开工（上下位机独立开发）。T03 依赖 T01（类型定义），T04 依赖 T01 和 T03。T05 在所有模块完成后进行联调。

---

> **文档结束** — 高见远 (Bob)，2025-07-15
