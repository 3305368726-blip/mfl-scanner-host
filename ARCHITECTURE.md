# 三维磁探伤扫描台 — 自动扫描系统架构设计

> **架构师**：高见远 (Bob)  
> **版本**：v1.0  
> **日期**：2025-07-15

---

## 目录

- [第 1 章：通信协议扩展设计](#第-1-章通信协议扩展设计)
- [第 2 章：文件清单](#第-2-章文件清单)
- [第 3 章：数据结构定义](#第-3-章数据结构定义)
- [第 4 章：核心流程 — 面扫完整时序](#第-4-章核心流程--面扫完整时序)
- [第 5 章：任务列表](#第-5-章任务列表)

---

## 第 1 章：通信协议扩展设计

### 1.1 现有通信架构回顾

上位机与下位机（ESP32-S3）通过 BLE 蓝牙通信，使用双特征架构：

| 特征 | UUID | 属性 | 用途 |
|------|------|------|------|
| 主特征 | `beb5483e-36e1-4688-b7f5-ea07361b26a8` | READ / WRITE / NOTIFY | 命令收发、状态上报、MFL 数据 |
| TMR 特征 | `d1a2b3c4-5678-4abc-9def-123456789abc` | READ / NOTIFY | 三通道 TMR 传感器数据流 |

数据帧以 `\r\n` 分隔。主特征支持 JSON（以 `{` 开头）和 CSV（逗号分隔）两种帧格式。TMR 特征仅用 CSV（`ch1,ch2,ch3`）。

现有电机命令格式：`M1/M2/M3 F/B <步数> <速度>`，如 `M1 F 3200 500`。

### 1.2 电机—坐标系映射

三台步进电机与三维空间的对应关系如下：

| 电机 | 物理轴 | 运动方向 | 行程范围 | 步进分辨率（设计常量，可调） |
|------|--------|----------|----------|------------------------------|
| M1 | X 轴 | 沿扫描台长边水平移动 | 0 ~ 300 mm | `STEPS_PER_MM_X = 80` |
| M2 | Y 轴 | 垂直 X 轴水平移动 | 0 ~ 100 mm | `STEPS_PER_MM_Y = 80` |
| M3 | Z 轴 | 传感器提离高度（竖直） | 0.1 ~ 10 mm | `STEPS_PER_MM_Z = 400` |

**分辨率说明**：`STEPS_PER_MM` 取决于丝杆导程和驱动器细分设置。以 1.8° 步进电机、16 细分（3200 步/圈）、导程 4mm 的丝杆为例：3200 ÷ 4 = 800 步/mm。此处暂设 80 步/mm 作为开发占位值，实际部署前需通过实测校准。Z 轴因提离精度要求更高，设 400 步/mm。

### 1.3 上位机 → 下位机指令（PC → MCU）

所有新增指令通过 BLE 主特征 WRITE 发送，格式与现有命令一致（纯文本，空格分隔参数）：

| 序号 | 指令名 | 格式 | 方向 | 功能说明 |
|------|--------|------|------|----------|
| 1 | `SCAN_POINT` | `SCAN_POINT <X> <Y> <Z> <DWELL>` | PC→MCU | 点扫模式：三轴移动到目标坐标 (X, Y, Z)，到位后停留 DWELL 毫秒等待传感器稳定，然后自动采集 TMR 数据并上报。采集完成后扫描自动结束。 |
| 2 | `SCAN_LINE` | `SCAN_LINE <AXIS> <START> <END> <STEP> <SPEED> <Z>` | PC→MCU | 线扫模式：沿指定轴 AXIS（`X` 或 `Y`）从 START(mm) 到 END(mm)，以 STEP(mm) 为步长、SPEED(mm/s) 为移动速度，在固定 Z 高度上逐点采集。另一轴保持当前位置不变。 |
| 3 | `SCAN_AREA` | `SCAN_AREA <X0> <Y0> <W> <H> <STEPX> <STEPY> <SPEED> <MODE> <Z>` | PC→MCU | 面扫模式：从起始角 (X0, Y0) 开始，覆盖宽 W(mm)、高 H(mm) 的矩形区域。X 方向步长 STEPX，Y 方向步长 STEPY，移动速度 SPEED(mm/s)。MODE=0 为蛇形路径（往返），MODE=1 为单向路径（每行回到 X0 侧）。Z 高度固定。 |
| 4 | `SCAN_ABORT` | `SCAN_ABORT` | PC→MCU | 紧急中止当前扫描任务：立即停止三轴电机运动并锁轴保持位置。已采集的数据保留在下位机内存中（掉电丢失）。 |
| 5 | `SCAN_PAUSE` | `SCAN_PAUSE` | PC→MCU | 暂停当前扫描：完成当前采集点的数据上报后暂停状态机，三轴锁轴保持当前位置。暂停期间仍可响应 STATUS 查询和手动命令。 |
| 6 | `SCAN_RESUME` | `SCAN_RESUME` | PC→MCU | 从暂停点恢复扫描：重新计算下一目标点坐标并启动电机，继续执行未完成的扫描任务。 |
| 7 | `HOME` | `HOME` | PC→MCU | 三轴归零：将 X、Y、Z 轴依次移动到原点位置 (homeX, homeY, homeZ)。原点由最近一次 `SET_ZERO` 设定。当前版本以软件坐标归零（不依赖机械限位开关）。 |
| 8 | `SET_ZERO` | `SET_ZERO` | PC→MCU | 坐标原点设定：将当前三轴实际位置记录为坐标原点 (0, 0, 0)。后续所有绝对坐标移动均以此为参考。通常在手动对位后执行。 |
| 9 | `MOVE_TO` | `MOVE_TO <X> <Y> <Z>` | PC→MCU | 手动定位：三轴移动到指定绝对坐标 (X, Y, Z)，到位后不触发采集。用于扫描前的预定位或调试。移动完成后上报 `move_done`。 |

**参数约束说明**：
- X 坐标范围：`0 ~ X_MAX_MM`（默认 300mm），步长最小 0.1mm
- Y 坐标范围：`0 ~ Y_MAX_MM`（默认 100mm），步长最小 0.1mm
- Z 坐标范围：`Z_MIN_MM ~ Z_MAX_MM`（默认 0.1 ~ 10mm）
- 停留时间 DWELL：`100 ~ 30000` ms
- 扫描速度 SPEED：`1 ~ 100` mm/s
- 面扫 MODE：`0` = 蛇形（serpentine），`1` = 单向（unidirectional）

### 1.4 下位机 → 上位机响应（MCU → PC）

所有响应通过 BLE 主特征 NOTIFY 推送，格式为单行 JSON（以 `\r\n` 结尾）：

| 序号 | 响应类型 | JSON 格式 | 方向 | 触发时机与说明 |
|------|----------|-----------|------|----------------|
| 1 | 命令确认 | `{"type":"ack","cmd":"SCAN_AREA ...","status":"ok"}` | MCU→PC | 命令已成功解析并开始执行。status 为 `"ok"` 表示接受，为 `"error"` 时附带 `"msg"` 字段说明原因（如参数越界、设备正忙）。 |
| 2 | 扫描开始 | `{"type":"scan_start","mode":"area","total_points":64000}` | MCU→PC | 扫描任务初始化完成，路径规划完毕。`total_points` 为预计总采集点数。上位机据此初始化进度条和存储空间。 |
| 3 | 扫描进度 | `{"type":"scan_progress","done":1200,"total":64000,"x":10.5,"y":5.0,"z":1.0}` | MCU→PC | 每完成一个采集点后推送。`done` 为已完成点数（含当前点），`x/y/z` 为当前采集点的坐标。上位机用于更新进度条百分比和当前位置显示。 |
| 4 | 采集数据 | `{"type":"scan_data","idx":1199,"x":10.5,"y":5.0,"z":1.0,"ch1":1.23,"ch2":-0.45,"ch3":2.10}` | MCU→PC | 单个采集点的完整数据。`idx` 为点序号（从 0 开始），`ch1/ch2/ch3` 为 TMR 传感器三通道电压值（mV，经滤波处理）。上位机将此数据追加到 collectedPoints 数组，并增量更新热力图。 |
| 5 | 扫描完成 | `{"type":"scan_complete","total":64000,"elapsed_ms":2145000}` | MCU→PC | 全部采集点已完成。`elapsed_ms` 为从 scan_start 到完成的实际耗时。上位机状态切换为 COMPLETED，触发自动保存。 |
| 6 | 扫描暂停 | `{"type":"scan_paused","at_point":1200}` | MCU→PC | 扫描已在第 `at_point` 个采集点处暂停（该点已完成采集）。上位机状态切换为 PAUSED，UI 显示"继续"按钮。 |
| 7 | 扫描中止 | `{"type":"scan_aborted","at_point":1200}` | MCU→PC | 扫描已被用户中止。`at_point` 为最后一个成功采集的点序号。上位机保留已采集数据，状态切换为 ABORTED。 |
| 8 | 移动到位 | `{"type":"move_done","x":100.0,"y":50.0,"z":2.0}` | MCU→PC | `MOVE_TO` 或 `HOME` 命令执行完成，已到达目标坐标。 |
| 9 | 错误报告 | `{"type":"scan_error","code":1,"msg":"motor stall detected"}` | MCU→PC | 扫描过程中发生异常。错误码：1=电机卡死超时，2=坐标越界，3=传感器读取失败。上位机状态切换为 ERROR，显示错误信息。 |

### 1.5 与现有协议的兼容性保证

新增扫描协议与现有系统完全兼容，具体措施如下：

1. **帧分隔符不变**：所有新增帧沿用 `\r\n` 分隔，与现有 BLE 通信的 `_parseFrame()` 和 `_parseTMRFrame()` 的分帧逻辑完全一致。
2. **通道不冲突**：`SCAN_*` 指令通过 BLE 主特征收发，与原有的 `M1/M2/M3` 电机命令、`STATUS`、`HELP` 等共享同一通道。`processSerialCommand()` 通过命令前缀（`SCAN_` vs `M1` vs `STATUS`）进行路由分发。
3. **TMR 流不受干扰**：TMR 传感器数据仍通过独立的 TMR 特征持续推送（`BLE_sendTMR`），不受扫描状态影响。扫描期间的采集数据通过主特征（`scan_data` JSON 帧）发送，两者走不同的 BLE 特征，互不阻塞。
4. **手动命令保留**：原有的 `M1/M2/M3 F/B/LOCK/UNLOCK/S`、`S/STOP`、`STATUS`、`HELP` 等全部手动电机控制命令完全保留。在扫描空闲或暂停状态下，用户仍可手动控制电机。
5. **JSON 帧路由**：`deviceBridge.js` 的 `_parseFrame()` 通过新增 `"type"` 字段的 switch-case 路由，将 `scan_*` 帧分发到对应回调，不影响现有 `{Bx, By, Bm, pos, t}` 格式的 MFL 数据帧解析。

---

## 第 2 章：文件清单

### 2.1 上位机（Vue3 Web 应用）

项目根目录：`C:/Users/liu/Desktop/__pycache__/mfl-web/`

| 序号 | 相对路径 | 操作 | 用途说明 |
|------|----------|------|----------|
| 1 | `src/core/scanTypes.ts` | **新增** | 所有扫描相关的 TypeScript 类型定义。包含：路径点 `ScanWaypoint`、采集数据点 `ScanDataPoint`、三种扫描模式的参数接口（`PointScanParams` / `LineScanParams` / `AreaScanParams`）、扫描任务 `ScanTask`、运行时状态 `ScanRuntime`、状态机枚举 `ScanEngineState`。所有类型从该文件统一导出。 |
| 2 | `src/core/scanPlanner.ts` | **新增** | 路径规划算法模块。提供三个核心函数：`planPointScan()` 生成单点任务、`planLineScan()` 计算线扫总点数和校验参数、`planAreaScan()` 计算面扫行列数和总点数。同时提供 `validateParams()` 参数合法性校验和 `generateScanCommand()` 将任务对象序列化为 MCU 指令字符串。 |
| 3 | `src/core/scanEngine.ts` | **新增** | 扫描执行状态机（Vue Composable）。管理 `IDLE → PLANNING → RUNNING → PAUSED/COMPLETED/ABORTED/ERROR` 的完整生命周期。提供 `start()` / `pause()` / `resume()` / `abort()` / `reset()` 方法。内部注册 deviceBridge 的扫描回调（onScanData / onScanProgress / onScanComplete / onScanError），自动维护 `collectedPoints` 数组和进度计算。导出 `useScanEngine()`。 |
| 4 | `src/components/PanelScanControl.vue` | **新增** | 扫描执行控制面板 UI 组件。包含：开始/暂停/继续/中止按钮组（根据状态动态切换可用性）、进度条（带百分比和点数统计）、剩余时间估算显示、当前采集点坐标实时显示、扫描状态指示灯（空闲○ / 运行●绿 / 暂停⏸黄 / 完成✓蓝 / 中止✕红 / 错误⚠红）。中止按钮需二次确认。 |
| 5 | `src/components/PanelScanParams.vue` | **修改** | 扩展现有三种扫描模式的专属参数输入控件。点扫模式：新增 `pointX`、`pointY`、`pointZ`（数字输入）、`dwellMs`（停留时间滑块 100~10000ms）。线扫模式：新增 `lineAxis`（X/Y 下拉选择）、`lineStart`、`lineEnd`、`lineStep`、`lineSpeed`、`lineZ`。面扫模式：新增 `areaX0`、`areaY0`、`areaW`、`areaH`、`areaStepX`、`areaStepY`、`areaSpeed`、`areaPathMode`（蛇形/单向下拉）、`areaZ`。emit 新增 `start-scan` 事件。 |
| 6 | `src/deviceBridge.js` | **修改** | 通信层扩展。新增 `sendScanCommand(cmd)` 方法封装 BLE 扫描指令发送；新增 `onScanData(cb)` / `onScanProgress(cb)` / `onScanComplete(cb)` / `onScanError(cb)` / `onScanStart(cb)` / `onScanPaused(cb)` / `onScanAborted(cb)` 回调注册方法；扩展 `_parseFrame()` 新增 `scan_*` 类型 JSON 帧的路由分发；新增 `_scanCallbacks` 对象管理所有扫描回调；扩展 `disconnect()` 自动清空扫描回调。 |
| 7 | `src/App.vue` | **修改** | 主应用集成。引入 `useScanEngine()` 和 `PanelScanControl` 组件；在左栏 `PanelScanParams` 下方挂载 `PanelScanControl`；扩展 `onParamsApply` 同步参数到 scanEngine；在 `tick()` 循环的已连接分支中，将 scanEngine 的增量数据路由到热力图和信号曲线更新；扩展 `clearSimulationData()` 在断连时自动调用 `scanEngine.reset()`；扩展 `doSaveRecord()` 保存时附带扫描数据点数组（如果存在）；新增 `onStartScan(params)` 事件处理。 |

### 2.2 下位机（ESP32-S3 固件）

项目根目录：`D:/develop/code/MCU/VScode/platformlo/esp32-s3/jingsai/`

| 序号 | 相对路径 | 操作 | 用途说明 |
|------|----------|------|----------|
| 1 | `src/scanner.h` | **新增** | 扫描模块头文件。定义步进分辨率常量 `STEPS_PER_MM_X/Y/Z` 和行程限制 `X_MAX_MM` / `Y_MAX_MM` / `Z_MAX_MM` / `Z_MIN_MM`；定义 `ScanState` 枚举（IDLE / MOVING / DWELLING / ACQUIRING / NEXT_POINT / PAUSED / COMPLETED / ABORTED）；定义 `ScanMode` 枚举（POINT / LINE / AREA）；定义 `AreaPathMode` 枚举（SERPENTINE / UNIDIRECTIONAL）；定义 `ScanTask` 结构体（包含所有扫描参数和运行时状态）；声明全部扫描 API 函数。 |
| 2 | `src/scanner.cpp` | **新增** | 扫描模块实现文件。包含：（1）坐标转换函数 `mm_to_steps()` / `steps_to_mm()`；（2）当前位置跟踪全局变量 `currentPosX/Y/Z`；（3）路径生成器 `_scanner_next_point()` 支持点扫/线扫/面扫三种模式的下一目标坐标计算，面扫实现蛇形（偶数行正序奇数行反序）和单向两种路径；（4）非阻塞状态机 `scanner_tick()` 每帧由 `loop()` 调用，管理 MOVING→DWELLING→ACQUIRING→NEXT_POINT 的状态流转；（5）采集触发与 JSON 帧组装上报；（6）暂停/恢复/中止处理。 |
| 3 | `src/main.cpp` | **修改** | 主程序集成。在文件头部 `#include "scanner.h"`；在 `processSerialCommand()` 中新增 9 条命令分支（SCAN_POINT / SCAN_LINE / SCAN_AREA / SCAN_ABORT / SCAN_PAUSE / SCAN_RESUME / MOVE_TO / SET_ZERO / HOME），每个分支解析参数后调用 scanner 模块对应函数；在 `loop()` 中于电机脉冲输出之后追加 `scanner_tick()` 调用（非阻塞）；在 `setup()` 末尾调用 `scanner_init()` 初始化扫描模块。保留所有原有 `M1/M2/M3` 命令不变。 |
| 4 | `src/BLE.h` | **不需修改** | 现有 BLE 接口已完全满足扫描协议需求。`BLE_sendStr()` 用于发送扫描进度和数据帧，`BLE_sendTMR()` 用于发送实时 TMR 流，`BLE_receiveAndReturnData()` 用于接收上位机命令。所有 SCAN_* 指令通过现有的主特征 WRITE 通道接收。 |
| 5 | `src/BLE.cpp` | **不需修改** | 双特征架构和 `\r\n` 分隔协议已天然支持扫描协议帧的收发。无需任何改动。 |

---

## 第 3 章：数据结构定义

### 3.1 TypeScript 类型定义（上位机 `src/core/scanTypes.ts`）

```typescript
// ═══════════════════════════════════════════════════════════
//  src/core/scanTypes.ts  —  三维磁探伤自动扫描类型系统
// ═══════════════════════════════════════════════════════════

// ─── 基础几何类型 ───

/** 单个路径点（规划阶段使用，仅存在于上位机内存中用于校验和预览） */
interface ScanWaypoint {
  index: number;          // 采集序号，从 0 开始
  x: number;              // X 坐标 (mm)，保留 1 位小数
  y: number;              // Y 坐标 (mm)，保留 1 位小数
  z: number;              // Z 高度 (mm)，保留 1 位小数
  dwellMs: number;        // 到位后停留时间 (ms)，默认 300
}

/** 单点采集结果（从 MCU 通过 BLE NOTIFY 回传，对应 scan_data 帧） */
interface ScanDataPoint {
  index: number;          // 采集序号，从 0 开始
  x: number;              // X 坐标 (mm)
  y: number;              // Y 坐标 (mm)
  z: number;              // Z 高度 (mm)
  ch1: number;            // TMR 通道 1 电压值 (mV)，经滤波处理
  ch2: number;            // TMR 通道 2 电压值 (mV)，经滤波处理
  ch3: number;            // TMR 通道 3 电压值 (mV)，经滤波处理
  timestamp: number;      // 采集时刻 (ms)，相对于扫描开始时间
}

// ─── 扫描模式枚举 ───

/** 扫描模式 */
type ScanMode = 'point'   // 点扫：单点定位采集
              | 'line'    // 线扫：沿单轴逐点采集
              | 'area';   // 面扫：二维区域逐行采集

/** 面扫路径模式 */
type AreaPathMode = 'serpentine'      // 蛇形路径：奇数行反向，连续走不用回起点
                  | 'unidirectional';  // 单向路径：每行采集完回到起点侧再走下一行

// ─── 各模式扫描参数 ───

/** 点扫参数 */
interface PointScanParams {
  x: number;              // 目标 X 坐标 (mm)，范围 0 ~ X_MAX_MM
  y: number;              // 目标 Y 坐标 (mm)，范围 0 ~ Y_MAX_MM
  z: number;              // 目标 Z 高度 (mm)，范围 Z_MIN_MM ~ Z_MAX_MM
  dwellMs: number;        // 停留时间 (ms)，范围 100 ~ 30000
}

/** 线扫参数 */
interface LineScanParams {
  axis: 'X' | 'Y';       // 扫描方向轴
  start: number;          // 起点坐标 (mm)，沿扫描轴方向
  end: number;            // 终点坐标 (mm)，沿扫描轴方向
  step: number;           // 步长 (mm)，最小 0.1
  speed: number;          // 移动速度 (mm/s)，范围 1 ~ 100
  z: number;              // 固定 Z 高度 (mm)
  fixedAxisValue?: number; // 非扫描轴的固定坐标 (mm)，默认使用当前位置
}

/** 面扫参数 */
interface AreaScanParams {
  x0: number;             // 起始 X 坐标 (mm)
  y0: number;             // 起始 Y 坐标 (mm)
  width: number;          // 区域宽度 (mm)，沿 X 方向
  height: number;         // 区域高度 (mm)，沿 Y 方向
  stepX: number;          // X 方向步长 (mm)，最小 0.1
  stepY: number;          // Y 方向步长 (mm)，最小 0.1
  speed: number;          // 移动速度 (mm/s)，范围 1 ~ 100
  pathMode: AreaPathMode; // 路径模式：蛇形 / 单向
  z: number;              // 固定 Z 高度 (mm)
}

/** 扫描参数联合类型（用于参数校验和传递） */
type ScanParams = PointScanParams | LineScanParams | AreaScanParams;

// ─── 扫描任务与运行时状态 ───

/** 扫描任务定义（由 scanPlanner 生成，发送给 MCU 执行） */
interface ScanTask {
  id: string;             // 任务唯一标识 (UUID v4)
  mode: ScanMode;         // 扫描模式
  params: ScanParams;     // 模式对应的参数
  totalPoints: number;    // 规划的总采集点数
  createdAt: number;      // 任务创建时间戳 (Date.now())
}

/** 扫描引擎状态枚举 */
enum ScanEngineState {
  IDLE       = 'idle',        // 空闲，等待开始
  PLANNING   = 'planning',    // 正在规划路径（瞬时状态）
  RUNNING    = 'running',     // 扫描执行中
  PAUSED     = 'paused',      // 已暂停
  COMPLETED  = 'completed',   // 正常完成
  ABORTED    = 'aborted',     // 被用户中止
  ERROR      = 'error',       // 发生错误
}

/** 参数校验结果 */
interface ValidationResult {
  valid: boolean;              // 是否通过校验
  errors: string[];            // 错误信息列表（每个字段一条）
}

/** 扫描引擎运行时状态（响应式对象，驱动 UI 更新） */
interface ScanRuntime {
  state: ScanEngineState;           // 当前状态
  task: ScanTask | null;            // 当前任务（IDLE 时为 null）
  collectedPoints: ScanDataPoint[]; // 已采集的数据点数组
  currentPointIndex: number;        // 当前正在执行/最近完成的点序号
  startedAt: number | null;         // 开始时间戳 (Date.now())
  elapsedMs: number;                // 已用时间 (ms)
  estimatedRemainingMs: number;     // 预估剩余时间 (ms)
  pointsPerSecond: number;          // 平均采集速率（点/秒）
  error: string | null;             // 错误信息（ERROR 状态时非空）
}

// ─── MCU 回传数据帧类型（用于 deviceBridge 解析后类型标注）───

/** scan_data 帧 */
interface ScanDataFrame {
  type: 'scan_data';
  idx: number;
  x: number;
  y: number;
  z: number;
  ch1: number;
  ch2: number;
  ch3: number;
}

/** scan_progress 帧 */
interface ScanProgressFrame {
  type: 'scan_progress';
  done: number;
  total: number;
  x: number;
  y: number;
  z: number;
}

/** scan_start 帧 */
interface ScanStartFrame {
  type: 'scan_start';
  mode: string;
  total_points: number;
}

/** scan_complete 帧 */
interface ScanCompleteFrame {
  type: 'scan_complete';
  total: number;
  elapsed_ms: number;
}

/** scan_paused 帧 */
interface ScanPausedFrame {
  type: 'scan_paused';
  at_point: number;
}

/** scan_aborted 帧 */
interface ScanAbortedFrame {
  type: 'scan_aborted';
  at_point: number;
}

/** scan_error 帧 */
interface ScanErrorFrame {
  type: 'scan_error';
  code: number;     // 1=电机卡死, 2=坐标越界, 3=传感器故障
  msg: string;
}

/** 所有扫描响应帧的联合类型 */
type ScanResponseFrame = ScanDataFrame
                       | ScanProgressFrame
                       | ScanStartFrame
                       | ScanCompleteFrame
                       | ScanPausedFrame
                       | ScanAbortedFrame
                       | ScanErrorFrame;

export type {
  ScanWaypoint, ScanDataPoint,
  ScanMode, AreaPathMode,
  PointScanParams, LineScanParams, AreaScanParams, ScanParams,
  ScanTask, ScanRuntime, ValidationResult,
  ScanDataFrame, ScanProgressFrame, ScanStartFrame, ScanCompleteFrame,
  ScanPausedFrame, ScanAbortedFrame, ScanErrorFrame, ScanResponseFrame,
};
export { ScanEngineState };
```

### 3.2 C++ 结构体与枚举定义（下位机 `src/scanner.h`）

```cpp
// ═══════════════════════════════════════════════════════════
//  src/scanner.h  —  ESP32-S3 三维扫描模块
// ═══════════════════════════════════════════════════════════

#ifndef SCANNER_H
#define SCANNER_H

#include <Arduino.h>

// ─── 步进分辨率常量（需根据实际机械结构校准）───
#define STEPS_PER_MM_X   80.0f     // X 轴：步数/mm
#define STEPS_PER_MM_Y   80.0f     // Y 轴：步数/mm
#define STEPS_PER_MM_Z   400.0f    // Z 轴：步数/mm（提离精度要求高）

// ─── 坐标行程限制 ───
#define X_MAX_MM         300.0f    // X 轴最大行程
#define Y_MAX_MM         100.0f    // Y 轴最大行程
#define Z_MAX_MM         10.0f     // Z 轴最大高度
#define Z_MIN_MM         0.1f      // Z 轴最小高度

// ─── 默认停留时间 ───
#define DWELL_MIN_MS     100       // 最短停留
#define DWELL_MAX_MS     30000     // 最长停留
#define DWELL_DEFAULT_MS 300       // 默认停留

// ─── 扫描状态枚举 ───
enum ScanState {
  SCAN_IDLE        = 0,  // 空闲，无扫描任务
  SCAN_MOVING      = 1,  // 正在向目标点移动
  SCAN_DWELLING    = 2,  // 到位后停留等待传感器稳定
  SCAN_ACQUIRING   = 3,  // 正在采集传感器数据
  SCAN_NEXT_POINT  = 4,  // 计算下一个路径点
  SCAN_PAUSED      = 5,  // 用户暂停
  SCAN_COMPLETED   = 6,  // 扫描正常完成
  SCAN_ABORTED     = 7   // 扫描被中止
};

// ─── 扫描模式枚举 ───
enum ScanMode {
  MODE_POINT = 0,   // 点扫
  MODE_LINE  = 1,   // 线扫
  MODE_AREA  = 2    // 面扫
};

// ─── 面扫路径模式枚举 ───
enum AreaPathMode {
  PATH_SERPENTINE     = 0,  // 蛇形路径（往返）
  PATH_UNIDIRECTIONAL = 1   // 单向路径（每行回起点）
};

// ─── 错误码枚举 ───
enum ScanErrorCode {
  ERR_NONE           = 0,  // 无错误
  ERR_MOTOR_STALL    = 1,  // 电机卡死超时
  ERR_COORD_OVERFLOW = 2,  // 坐标越界
  ERR_SENSOR_FAIL    = 3   // 传感器读取失败
};

// ─── 扫描任务结构体 ───
struct ScanTask {
  // —— 模式标识 ——
  ScanMode      mode;           // 当前扫描模式
  ScanState     state;          // 当前状态机状态
  ScanErrorCode errorCode;      // 错误码（SCAN_IDLE 时为 ERR_NONE）

  // —— 点扫参数 ——
  float   pointX;               // 目标 X (mm)
  float   pointY;               // 目标 Y (mm)
  float   pointZ;               // 目标 Z (mm)
  int     dwellMs;              // 停留时间 (ms)

  // —— 线扫参数 ——
  char    lineAxis;             // 扫描轴：'X' 或 'Y'
  float   lineStart;            // 起点 (mm)
  float   lineEnd;              // 终点 (mm)
  float   lineStep;             // 步长 (mm)
  float   lineSpeed;            // 速度 (mm/s)
  float   lineZ;                // 固定 Z (mm)
  float   lineFixedAxisPos;     // 非扫描轴的固定位置 (mm)

  // —— 面扫参数 ——
  float        areaX0;          // 起始 X (mm)
  float        areaY0;          // 起始 Y (mm)
  float        areaW;           // 区域宽度 (mm)
  float        areaH;           // 区域高度 (mm)
  float        areaStepX;       // X 步长 (mm)
  float        areaStepY;       // Y 步长 (mm)
  float        areaSpeed;       // 速度 (mm/s)
  float        areaZ;           // 固定 Z (mm)
  AreaPathMode areaPathMode;    // 路径模式

  // —— 运行时状态 ——
  long    totalPoints;          // 总采集点数
  long    currentPointIndex;    // 当前点序号（0-based）
  float   currentX;             // 当前目标 X (mm)
  float   currentY;             // 当前目标 Y (mm)
  float   currentZ;             // 当前目标 Z (mm)
  float   homeX;                // 原点 X (mm)，由 SET_ZERO 设定
  float   homeY;                // 原点 Y (mm)
  float   homeZ;                // 原点 Z (mm)
  unsigned long scanStartTime;  // 扫描开始时刻 (millis)
  unsigned long dwellStartTime; // 当前点停留开始时刻 (millis)
  unsigned long moveStartTime;  // 当前段移动开始时刻 (millis)，用于超时检测
  unsigned long elapsedAccum;   // 暂停前累计耗时 (ms)，恢复时继续累加

  // —— 面扫路径生成器内部状态 ——
  int     areaRow;              // 当前行号（0-based）
  int     areaCol;              // 当前列号（0-based）
  int     areaRows;             // 总行数 = ceil(height / stepY) + 1
  int     areaCols;             // 总列数 = ceil(width / stepX) + 1
  bool    areaRowReverse;       // 当前行是否反向（蛇形奇数行）
  float   areaRowY;             // 当前行的 Y 坐标
};

// ─── 全局扫描任务实例（单例）───
extern ScanTask scanTask;

// ─── API 函数声明 ───

/** 初始化扫描模块（setup 中调用） */
void scanner_init();

/** 每帧调用的非阻塞状态机（loop 中调用） */
void scanner_tick();

/** 启动点扫 */
void scanner_start_point(float x, float y, float z, int dwellMs);

/** 启动线扫 */
void scanner_start_line(char axis, float start, float end,
                        float step, float speed, float z);

/** 启动面扫 */
void scanner_start_area(float x0, float y0, float w, float h,
                        float stepX, float stepY, float speed,
                        int pathMode, float z);

/** 紧急中止扫描 */
void scanner_abort();

/** 暂停扫描（完成当前点后暂停） */
void scanner_pause();

/** 从暂停点恢复扫描 */
void scanner_resume();

/** 手动移动到指定坐标（不触发采集） */
void scanner_move_to(float x, float y, float z);

/** 设定当前位置为坐标原点 */
void scanner_set_zero();

/** 三轴归零（移动到原点） */
void scanner_home();

/** 查询扫描模块是否忙碌 */
bool scanner_is_busy();

/** 获取当前扫描状态 */
ScanState scanner_get_state();

/** 获取当前点序号 */
long scanner_point_index();

/** 获取总点数 */
long scanner_total_points();

// ─── 内部辅助函数（scanner.cpp 内部使用）───

/** 将毫米坐标转换为电机步数 */
long mm_to_steps(float mm, char axis);

/** 将电机步数转换为毫米坐标 */
float steps_to_mm(long steps, char axis);

/** 发送 BLE 扫描响应帧（封装 BLE_sendStr） */
void scanner_send_json(const char* json);

/** 碰撞/行程保护：检查坐标是否在允许范围内 */
bool scanner_check_bounds(float x, float y, float z);

/** 等待三轴电机全部停止 */
bool scanner_all_motors_stopped();

/** 计算下一个路径点坐标（面扫/线扫模式） */
void scanner_next_point();

#endif // SCANNER_H
```

### 3.3 数据结构关系说明

**上位机数据流**：

```
PanelScanParams (用户输入)
       │
       ▼
scanPlanner.planXxx() ──→ ScanTask (校验 + 总点数计算)
       │
       ▼
scanPlanner.generateScanCommand() ──→ 字符串 "SCAN_AREA ..."
       │
       ▼
deviceBridge.sendScanCommand() ──→ BLE WRITE → ESP32
       │
       ▼ (BLE NOTIFY 回传)
deviceBridge._parseFrame() ──→ scan_data 帧
       │
       ▼
scanEngine 回调 ──→ ScanDataPoint[] (collectedPoints)
       │
       ▼
App.vue tick() ──→ 热力图 / 信号图渲染
```

**下位机数据流**：

```
BLE_receiveAndReturnData() ──→ "SCAN_AREA 0 0 200 80 ..."
       │
       ▼
processSerialCommand() ──→ scanner_start_area(...)
       │
       ▼
scanTask 结构体填充 ──→ totalPoints / areaCols / areaRows 计算
       │
       ▼
scanner_tick() 循环 ──→ MOVING → DWELLING → ACQUIRING → NEXT_POINT
       │                        │            │
       │                        │            └── tmrReadAndSend() → 组装 scan_data JSON
       │                        │
       │                        └── millis() 计时
       │
       └── startMotor(motor1/2/3) → runMotorPulse() 非阻塞脉冲
```

---

## 第 4 章：核心流程 — 面扫完整时序

### 4.1 交互模型概述

**核心原则**：上位机只发送一行扫描参数，下位机自主完成全部路径生成和逐点采集。

```
上位机职责                           下位机职责
───────────                         ──────────
1. 用户参数输入与校验               1. 接收并解析一行 SCAN_AREA 命令
2. 计算 totalPoints（用于 UI）      2. 内部生成全部路径点（按需生成，不存储）
3. 发送一行 SCAN_AREA 参数          3. 非阻塞状态机驱动三轴移动
4. 被动接收 scan_data 帧            4. 到位→停留→采集→上报 自动化
5. 实时渲染热力图/信号图            5. 暂停/恢复/中止响应
6. 最终保存完整扫描数据             6. 异常检测与上报
```

**为什么选择下位机自主执行**：面扫 200mm × 80mm 区域，步长 0.5mm，总采集点 = 400 × 160 = 64,000 点。如果上位机逐点下发坐标，需要 64,000 次 BLE WRITE（每次约 20ms），仅通信开销就超过 21 分钟。下位机自主执行则将通信量从 64,000 次降到 1 次发送 + 64,000 次接收，效率提升 3 个数量级。

### 4.2 面扫完整时序（蛇形路径，200 × 80mm，步长 0.5mm，速度 20mm/s，Z = 1.0mm）

以下按时间顺序详细描述从用户点击"开始扫描"到扫描完成的每一帧交互：

---

**阶段 0：参数准备（用户操作）**

| 步骤 | 位置 | 操作 |
|------|------|------|
| U1 | PanelScanParams.vue | 用户选择扫描模式为"面扫" |
| U2 | PanelScanParams.vue | 用户输入参数：X0=0, Y0=0, 宽度=200, 高度=80, 步长X=0.5, 步长Y=0.5, 速度=20, 路径模式=蛇形, Z=1.0 |
| U3 | PanelScanParams.vue | 用户点击"应用参数"，参数通过 `params-apply` 事件传递到 App.vue 的 `scanParams` |
| U4 | PanelScanControl.vue | 用户点击"开始扫描"按钮 |

---

**阶段 1：PLANNING（上位机规划，约 10ms）**

| 步骤 | 组件 | 操作 |
|------|------|------|
| P1 | PanelScanControl | emit `start-scan` 事件，携带 areaParams 对象 |
| P2 | App.vue → scanEngine | `onStartScan(params)` → `scanEngine.start(params)` |
| P3 | scanEngine | 状态切换 `state = PLANNING`，UI 立即显示"规划中…" |
| P4 | scanEngine → scanPlanner | `planAreaScan(params)` 被调用 |
| P5 | scanPlanner | `validateParams('area', params)` → `{ valid: true, errors: [] }` |
| P6 | scanPlanner | 计算：cols = ceil(200/0.5) + 1 = 401，rows = ceil(80/0.5) + 1 = 161 |
| P7 | scanPlanner | totalPoints = 401 × 161 = 64,561 |
| P8 | scanPlanner | 生成 taskId（UUID），构造 `ScanTask` 对象 |
| P9 | scanPlanner | `generateScanCommand(task)` → 字符串 `"SCAN_AREA 0 0 200 80 0.5 0.5 20 0 1.0"` |
| P10 | scanEngine → deviceBridge | `sendScanCommand("SCAN_AREA 0 0 200 80 0.5 0.5 20 0 1.0")` |
| P11 | deviceBridge | `bleSendCommand("SCAN_AREA 0 0 200 80 0.5 0.5 20 0 1.0")` → BLE WRITE |
| P12 | scanEngine | 注册 deviceBridge 回调：onScanStart, onScanData, onScanProgress, onScanComplete, onScanError |

---

**阶段 2：下位机接收与初始化（约 5ms）**

| 步骤 | 组件 | 操作 |
|------|------|------|
| M1 | ESP32 BLE | `BLE_receiveAndReturnData()` 返回 `"SCAN_AREA 0 0 200 80 0.5 0.5 20 0 1.0"` |
| M2 | main.cpp | `processSerialCommand("SCAN_AREA 0 0 200 80 0.5 0.5 20 0 1.0")` |
| M3 | main.cpp | 解析参数：X0=0, Y0=0, W=200, H=80, STEPX=0.5, STEPY=0.5, SPEED=20, MODE=0, Z=1.0 |
| M4 | main.cpp → scanner.cpp | `scanner_start_area(0, 0, 200, 80, 0.5, 0.5, 20, 0, 1.0)` |
| M5 | scanner.cpp | 填充 scanTask 结构体：mode=MODE_AREA, areaCols=401, areaRows=161, totalPoints=64561, areaPathMode=PATH_SERPENTINE |
| M6 | scanner.cpp | `scanner_send_json("{\"type\":\"ack\",\"cmd\":\"SCAN_AREA...\",\"status\":\"ok\"}")` → BLE NOTIFY |
| M7 | scanner.cpp | `scanner_send_json("{\"type\":\"scan_start\",\"mode\":\"area\",\"total_points\":64561}")` → BLE NOTIFY |
| M8 | scanner.cpp | 计算第一个路径点：areaRow=0, areaCol=0, currentX=0.0, currentY=0.0, currentZ=1.0 |
| M9 | scanner.cpp | `mm_to_steps(0.0, 'X')` → 0 步, `mm_to_steps(0.0, 'Y')` → 0 步, `mm_to_steps(1.0, 'Z')` → 400 步 |
| M10 | scanner.cpp | 如果 Z 轴需要移动：`startMotor(motor3, direction, 400, speed_converted)` |
| M11 | scanner.cpp | scanTask.state = SCAN_MOVING，scanTask.scanStartTime = millis() |

---

**阶段 3：上位机确认（约 5ms）**

| 步骤 | 组件 | 操作 |
|------|------|------|
| W1 | deviceBridge | BLE NOTIFY 到达 → `_parseFrame("{\"type\":\"ack\",...}")` → 路由到 scanEngine 内部确认逻辑 |
| W2 | deviceBridge | BLE NOTIFY 到达 → `_parseFrame("{\"type\":\"scan_start\",...}")` → onScanStart 回调 |
| W3 | scanEngine | onScanStart 触发：`state = RUNNING`，`task.totalPoints = 64561` |
| W4 | PanelScanControl | 响应式更新：进度条初始化为 0/64561，状态指示灯变绿 ●，显示"运行中" |
| W5 | PanelScanControl | 开始计时：`startedAt = Date.now()`，每 500ms 更新 elapsedMs 和 estimatedRemainingMs |

---

**阶段 4：逐点采集循环（重复 64,561 次）**

以下为单个采集点的完整子流程（以第 N 个点为例）：

**子阶段 4a：SCAN_MOVING（电机移动）**

| 步骤 | 组件 | 操作 |
|------|------|------|
| A1 | scanner_tick() | 状态 = SCAN_MOVING |
| A2 | scanner_tick() | 检查 `!motor1.running && !motor2.running && !motor3.running`？ |
| A3 | | 如果还在运行 → 直接 return（runMotorPulse 在 loop 中并行执行） |
| A4 | | 如果全部停止 → 到位！记录 `dwellStartTime = millis()`，`state = SCAN_DWELLING` |
| A5 | | 同时检查超时：如果 `millis() - moveStartTime > 10000`（10 秒），判定电机卡死：`errorCode = ERR_MOTOR_STALL`，发送 `scan_error` 帧，`state = SCAN_ABORTED` |

**子阶段 4b：SCAN_DWELLING（停留稳定）**

| 步骤 | 组件 | 操作 |
|------|------|------|
| B1 | scanner_tick() | 状态 = SCAN_DWELLING |
| B2 | scanner_tick() | 检查 `millis() - dwellStartTime >= scanTask.dwellMs`（默认 300ms）？ |
| B3 | | 如果停留时间未到 → 直接 return |
| B4 | | 如果停留时间已到 → `state = SCAN_ACQUIRING` |

**子阶段 4c：SCAN_ACQUIRING（传感器采集与上报）**

| 步骤 | 组件 | 操作 |
|------|------|------|
| C1 | scanner_tick() | 状态 = SCAN_ACQUIRING |
| C2 | scanner_tick() | 读取 TMR 传感器当前滤波值：filterCh1.k_est, filterCh2.k_est, filterCh3.k_est |
| C3 | scanner_tick() | 组装 scan_data JSON：`{"type":"scan_data","idx":N,"x":currentX,"y":currentY,"z":currentZ,"ch1":f1,"ch2":f2,"ch3":f3}` |
| C4 | scanner_tick() | `BLE_sendStr(scan_data_json, 0)` → 立即通过主特征 NOTIFY 发送 |
| C5 | scanner_tick() | 组装 scan_progress JSON：`{"type":"scan_progress","done":N+1,"total":64561,"x":currentX,"y":currentY,"z":currentZ}` |
| C6 | scanner_tick() | `BLE_sendStr(scan_progress_json, 0)` → 立即发送 |
| C7 | scanner_tick() | `currentPointIndex++`，`state = SCAN_NEXT_POINT` |

**上位机接收（并行发生）**：

| 步骤 | 组件 | 操作 |
|------|------|------|
| C8 | deviceBridge | BLE NOTIFY → `_parseFrame(scan_data_json)` → 识别 `type: "scan_data"` → 路由到 onScanData 回调 |
| C9 | scanEngine | onScanData 回调：将 dataPoint 追加到 `collectedPoints[]` |
| C10 | App.vue tick() | 检测到 `collectedPoints` 有新数据 → 增量更新热力图对应像素 → 增量更新信号曲线 |
| C11 | deviceBridge | BLE NOTIFY → `_parseFrame(scan_progress_json)` → 识别 `type: "scan_progress"` → 路由到 onScanProgress 回调 |
| C12 | scanEngine | onScanProgress 回调：更新 `currentPointIndex`、`elapsedMs`、`estimatedRemainingMs` |
| C13 | PanelScanControl | 响应式更新：进度条百分比、已采集点数、当前坐标显示、剩余时间 |

**子阶段 4d：SCAN_NEXT_POINT（路径生成）**

| 步骤 | 组件 | 操作 |
|------|------|------|
| D1 | scanner_tick() | 状态 = SCAN_NEXT_POINT |
| D2 | scanner_tick() | 调用 `scanner_next_point()` |

**scanner_next_point() 内部逻辑（面扫蛇形模式）**：

| 步骤 | 操作 |
|------|------|
| D3 | 递增 areaCol：`areaCol++` |
| D4 | 检查是否超出行末：`areaCol >= areaCols`？ |
| D5 | 如果未超出行末 → 根据 areaRowReverse 计算 currentX：正向 = areaCol × stepX，反向 = (areaCols-1-areaCol) × stepX |
| D6 | 如果超出行末 → `areaCol = 0`，`areaRow++` |
| D7 | 检查是否超出总行数：`areaRow >= areaRows`？ |
| D8 | 如果超出 → `state = SCAN_COMPLETED`，发送 scan_complete 帧，return |
| D9 | 如果未超出 → `areaRowReverse = !areaRowReverse`（蛇形翻转），计算新的 areaRowY = areaRow × stepY |
| D10 | 计算新点坐标：currentX = areaRowReverse ? (areaCols-1) × stepX : 0，currentY = areaRowY，currentZ = areaZ |
| D11 | 坐标→步数转换：targetStepsX = mm_to_steps(currentX - currentPosX, 'X')，同理 Y、Z |
| D12 | 如果 X 需要移动：`startMotor(motor1, dir, abs(targetStepsX), speed)` |
| D13 | 如果 Y 需要移动：`startMotor(motor2, dir, abs(targetStepsY), speed)` |
| D14 | 如果 Z 需要移动：`startMotor(motor3, dir, abs(targetStepsZ), speed_z)` |
| D15 | 更新 currentPosX/Y/Z 为 target 值 |
| D16 | `state = SCAN_MOVING`，`moveStartTime = millis()` |
| D17 | 返回 A1，开始下一个点的循环 |

---

**阶段 5：扫描完成**

| 步骤 | 组件 | 操作 |
|------|------|------|
| E1 | scanner_tick() | `scanner_next_point()` 检测 `areaRow >= areaRows` → `state = SCAN_COMPLETED` |
| E2 | scanner.cpp | 计算 elapsed：`millis() - scanTask.scanStartTime + elapsedAccum` |
| E3 | scanner.cpp | `scanner_send_json("{\"type\":\"scan_complete\",\"total\":64561,\"elapsed_ms\":2145000}")` → BLE NOTIFY |
| E4 | deviceBridge | `_parseFrame()` 识别 `type: "scan_complete"` → onScanComplete 回调 |
| E5 | scanEngine | onScanComplete 回调：`state = COMPLETED`，最终统计 |
| E6 | App.vue | 触发 `doSaveRecord()` 自动保存：scanMode, scanRange, 全部 64561 个 ScanDataPoint |
| E7 | PanelScanControl | 状态指示灯变蓝 ✓，显示"扫描完成"，进度条 100% |
| E8 | App.vue | 弹出提示："✅ 面扫完成：64,561 点，耗时 35.75 分钟" |

---

### 4.3 暂停/恢复子流程

```
用户点击「暂停」
  │
  ▼
scanEngine.pause() → sendScanCommand("SCAN_PAUSE")
  │
  ▼ BLE WRITE
processSerialCommand("SCAN_PAUSE")
  │
  ▼
scanTask.pauseRequested = true  （设置暂停标志）
  │
  ▼ (scanner_tick 在当前点采集完成后检查)
if (pauseRequested && state == SCAN_NEXT_POINT) {
    state = SCAN_PAUSED;
    pauseRequested = false;
    锁轴三电机;
    scanner_send_json("{\"type\":\"scan_paused\",\"at_point\":N}");
    保存 elapsedAccum = millis() - scanStartTime;
}
  │
  ▼ BLE NOTIFY
scanEngine: state = PAUSED
PanelScanControl: 显示「继续」按钮
─── 等待用户操作 ───
用户点击「继续」
  │
  ▼
scanEngine.resume() → sendScanCommand("SCAN_RESUME")
  │
  ▼ BLE WRITE
processSerialCommand("SCAN_RESUME")
  │
  ▼
scanTask.state = SCAN_NEXT_POINT;
scanTask.scanStartTime = millis();  // 重置计时起点
  │
  ▼
scanner_next_point() → 计算下一个点 → startMotor() → SCAN_MOVING
  │
  ▼
继续逐点采集循环...
```

### 4.4 紧急中止子流程

```
用户点击「中止」（二次确认后）
  │
  ▼
scanEngine.abort() → sendScanCommand("SCAN_ABORT")
  │
  ▼ BLE WRITE
processSerialCommand("SCAN_ABORT")
  │
  ▼
stopAllMotors();         // 立即停止三轴脉冲
lockMotor(motor1/2/3);   // 锁轴保持位置
scanTask.state = SCAN_ABORTED;
  │
  ▼
scanner_send_json("{\"type\":\"scan_aborted\",\"at_point\":N}");
  │
  ▼ BLE NOTIFY
scanEngine: state = ABORTED
scanEngine: 保留 collectedPoints（前 N 个点的数据不丢失）
PanelScanControl: 状态指示灯变红 ✕，显示"已中止，数据已保留"
```

---

## 第 5 章：任务列表

### 5.1 所需依赖包

**上位机**：
```
# 无需新增任何第三方包
# 现有技术栈完全满足：
# - Vue 3 (已安装) — 响应式框架
# - ECharts 5 (已安装) — 热力图和信号曲线
# 所有新功能使用纯 TypeScript + Vue 3 Composition API 实现
```

**下位机**：
```
# 无需新增任何 Arduino 库
# 现有依赖完全满足：
# - BLEDevice / BLEServer / BLECharacteristic (已安装) — BLE 通信
# - Adafruit_ADS1X15 (已安装) — TMR 传感器 ADC
# - U8g2lib (已安装) — OLED 显示
# - Wire (已安装) — I2C 通信
# 所有新功能使用纯 C++ 实现，零额外依赖
```

### 5.2 实现任务总表

| 任务 ID | 任务名称 | 涉及文件 | 依赖 | 优先级 | 预估工时 |
|---------|----------|----------|------|--------|----------|
| **T01** | 项目基础设施 — 类型定义 + 通信层扩展 + 参数面板修改 | `src/core/scanTypes.ts`(新), `src/deviceBridge.js`(改), `src/components/PanelScanParams.vue`(改) | 无 | P0 | 4h |
| **T02** | 下位机扫描模块 — 坐标系统 + 状态机 + 指令解析 | `src/scanner.h`(新), `src/scanner.cpp`(新), `src/main.cpp`(改) | 无 | P0 | 6h |
| **T03** | 上位机扫描引擎 — 路径规划 + 状态管理 | `src/core/scanPlanner.ts`(新), `src/core/scanEngine.ts`(新) | T01 | P0 | 3h |
| **T04** | 扫描控制 UI — 操作面板 + 进度可视化 + 主应用集成 | `src/components/PanelScanControl.vue`(新), `src/App.vue`(改) | T01, T03 | P1 | 3h |
| **T05** | 端到端联调 — 命令闭环 + 数据链路验证 + 异常处理 | `src/deviceBridge.js`(改), `src/scanner.cpp`(改), `src/main.cpp`(改) | T02, T03, T04 | P1 | 4h |

### 5.3 任务依赖图

```mermaid
graph TD
    T01["T01: 项目基础设施<br/>scanTypes.ts + deviceBridge.js 扩展<br/>+ PanelScanParams.vue 修改"]
    T02["T02: 下位机扫描模块<br/>scanner.h + scanner.cpp<br/>+ main.cpp 命令分支"]
    T03["T03: 上位机扫描引擎<br/>scanPlanner.ts<br/>+ scanEngine.ts"]
    T04["T04: 扫描控制 UI<br/>PanelScanControl.vue<br/>+ App.vue 集成"]
    T05["T05: 端到端联调<br/>deviceBridge.js 纠错<br/>+ scanner.cpp 纠错<br/>+ main.cpp 纠错"]

    T03 --> T01
    T04 --> T01
    T04 --> T03
    T05 --> T02
    T05 --> T03
    T05 --> T04
```

> **并行策略**：T01（上位机基础设施）和 T02（下位机扫描模块）之间零依赖，可同时开工，分别由前端工程师和嵌入式工程师独立开发。T03 依赖 T01 的类型定义完成后才能开始。T04 依赖 T01 和 T03。T05 在所有模块开发完成后进行集成联调。

### 5.4 各任务详细说明

---

#### T01：项目基础设施 — 类型定义 + 通信层扩展 + 参数面板修改

**前置条件**：无

**目标**：建立上位机的完整类型系统；扩展 BLE 通信层以支持扫描协议帧的收发和路由；扩展参数面板使三种扫描模式各自拥有完整的参数输入控件。

**涉及文件与具体改动**：

**文件 1：`src/core/scanTypes.ts`（新建）**

此文件是上位机所有扫描相关代码的类型基础，后续所有模块（scanPlanner、scanEngine、PanelScanControl、deviceBridge 的扫描部分）都依赖此文件的类型定义。需包含以下完整内容：

- 基础几何类型：`ScanWaypoint` 接口（index, x, y, z, dwellMs），`ScanDataPoint` 接口（index, x, y, z, ch1, ch2, ch3, timestamp）
- 模式枚举：`ScanMode` 类型（'point' | 'line' | 'area'），`AreaPathMode` 类型（'serpentine' | 'unidirectional'）
- 参数接口：`PointScanParams`（x, y, z, dwellMs），`LineScanParams`（axis, start, end, step, speed, z, fixedAxisValue?），`AreaScanParams`（x0, y0, width, height, stepX, stepY, speed, pathMode, z），以及 `ScanParams` 联合类型
- 任务与状态：`ScanTask` 接口（id, mode, params, totalPoints, createdAt），`ScanRuntime` 接口（state, task, collectedPoints, currentPointIndex, startedAt, elapsedMs, estimatedRemainingMs, pointsPerSecond, error），`ScanEngineState` 枚举（IDLE, PLANNING, RUNNING, PAUSED, COMPLETED, ABORTED, ERROR），`ValidationResult` 接口（valid, errors[]）
- MCU 响应帧类型：`ScanDataFrame`，`ScanProgressFrame`，`ScanStartFrame`，`ScanCompleteFrame`，`ScanPausedFrame`，`ScanAbortedFrame`，`ScanErrorFrame`，以及 `ScanResponseFrame` 联合类型
- 使用 `export type {}` 和 `export {}` 统一导出

**文件 2：`src/deviceBridge.js`（修改）**

在现有 `useDevice()` composable 的返回值对象中新增以下方法和逻辑：

- **新增方法**（在 `useDevice()` 返回对象中）：
  - `sendScanCommand(cmd)` — 对 `bleSendCommand(cmd)` 的薄封装，未来可在此添加超时重试和 ack 等待逻辑
  - `onScanStart(callback)` — 注册 scan_start 帧回调
  - `onScanData(callback)` — 注册 scan_data 帧回调
  - `onScanProgress(callback)` — 注册 scan_progress 帧回调
  - `onScanComplete(callback)` — 注册 scan_complete 帧回调
  - `onScanPaused(callback)` — 注册 scan_paused 帧回调
  - `onScanAborted(callback)` — 注册 scan_aborted 帧回调
  - `onScanError(callback)` — 注册 scan_error 帧回调
  - `clearScanCallbacks()` — 清空所有扫描回调（disconnect 时调用）

- **新增内部机制**：
  - 在模块顶层新增 `_scanCallbacks` 对象：`{ onScanStart: [], onScanData: [], onScanProgress: [], onScanComplete: [], onScanPaused: [], onScanAborted: [], onScanError: [] }`
  - 扩展 `_parseFrame(raw)` 函数：在以 `{` 开头的 JSON 分支中，新增对 `"type"` 字段的 switch-case 路由：
    - `"scan_start"` → 遍历 `_scanCallbacks.onScanStart`
    - `"scan_data"` → 遍历 `_scanCallbacks.onScanData`
    - `"scan_progress"` → 遍历 `_scanCallbacks.onScanProgress`
    - `"scan_complete"` → 遍历 `_scanCallbacks.onScanComplete`
    - `"scan_paused"` → 遍历 `_scanCallbacks.onScanPaused`
    - `"scan_aborted"` → 遍历 `_scanCallbacks.onScanAborted`
    - `"scan_error"` → 遍历 `_scanCallbacks.onScanError`
    - 原有 `{Bx, By, Bm, pos, t}` 格式的 MFL 数据帧不受影响，继续走原有逻辑
  - 在 `disconnect()` 和 `_clearDeviceState()` 中追加调用 `clearScanCallbacks()`

**文件 3：`src/components/PanelScanParams.vue`（修改）**

在现有三种模式（'单点'/'线扫'/'面扫'）的基础上，为每种模式扩展所属的完整参数输入控件：

- **点扫模式（原 '单点'）**：
  - 新增 `pointX` 数字输入（范围 0~300，步进 0.5）
  - 新增 `pointY` 数字输入（范围 0~100，步进 0.5）
  - 新增 `pointZ` 数字输入（范围 0.1~10，步进 0.1）
  - 新增 `dwellMs` 滑块输入（范围 100~10000，默认 2000）
  - 保留原 `singlePoint` 改为映射到 `pointX`

- **线扫模式**：
  - 新增 `lineAxis` 下拉选择（'X' / 'Y'）
  - 新增 `lineStart`、`lineEnd` 数字输入
  - 新增 `lineStep` 数字输入（最小 0.1）
  - 新增 `lineSpeed` 数字输入（范围 1~100）
  - 新增 `lineZ` 数字输入（提离高度）
  - 保留原 step 和 speed 参数，改为映射到 lineStep 和 lineSpeed

- **面扫模式**：
  - 新增 `areaX0`、`areaY0` 起始坐标输入
  - 新增 `areaW`（宽度）、`areaH`（高度）输入
  - 新增 `areaStepX`、`areaStepY` 步长输入
  - 新增 `areaSpeed` 速度输入
  - 新增 `areaPathMode` 下拉选择（'蛇形' / '单向'）
  - 新增 `areaZ` 高度输入
  - 保留原 xStart/xEnd/yStart/yEnd，改为映射到 areaX0/areaY0/areaW/areaH

- **新增事件**：在 `defineEmits` 中新增 `'start-scan'` 事件。在"应用参数"按钮旁新增"开始扫描"按钮，点击时 emit `start-scan` 事件并携带当前模式对应的完整参数对象。

---

#### T02：下位机扫描模块 — 坐标系统 + 状态机 + 指令解析

**前置条件**：无（与 T01 可并行开发）

**目标**：在 ESP32-S3 固件中实现完整的三维坐标系统、非阻塞扫描状态机和路径生成器，使下位机能自主接收扫描参数并执行完整的点扫/线扫/面扫序列。

**涉及文件与具体改动**：

**文件 1：`src/scanner.h`（新建）**

完整头文件，包含第 3.2 节中定义的全部内容：

- 步进分辨率常量 `STEPS_PER_MM_X/Y/Z`
- 行程限制常量 `X_MAX_MM` / `Y_MAX_MM` / `Z_MAX_MM` / `Z_MIN_MM`
- 停留时间常量 `DWELL_MIN_MS` / `DWELL_MAX_MS` / `DWELL_DEFAULT_MS`
- `ScanState` 枚举（8 个状态值，赋明确整数值 0~7）
- `ScanMode` 枚举（MODE_POINT=0, MODE_LINE=1, MODE_AREA=2）
- `AreaPathMode` 枚举（PATH_SERPENTINE=0, PATH_UNIDIRECTIONAL=1）
- `ScanErrorCode` 枚举（ERR_NONE=0, ERR_MOTOR_STALL=1, ERR_COORD_OVERFLOW=2, ERR_SENSOR_FAIL=3）
- `ScanTask` 结构体（完整包含点扫/线扫/面扫的所有参数字段 + 运行时状态字段 + 面扫路径生成器内部状态字段）
- 全局 extern 声明 `extern ScanTask scanTask;`
- 所有 API 函数声明（scanner_init, scanner_tick, scanner_start_point/line/area, scanner_abort/pause/resume, scanner_move_to, scanner_set_zero, scanner_home, scanner_is_busy, scanner_get_state, scanner_point_index, scanner_total_points）
- 内部辅助函数声明（mm_to_steps, steps_to_mm, scanner_send_json, scanner_check_bounds, scanner_all_motors_stopped, scanner_next_point）

**文件 2：`src/scanner.cpp`（新建）**

完整实现文件，需实现以下核心逻辑：

**(a) 全局状态**：
```cpp
ScanTask scanTask;                          // 全局扫描任务实例
float currentPosX = 0, currentPosY = 0, currentPosZ = 0;  // 当前实际位置 (mm)
bool pauseRequested = false;                // 暂停请求标志
```

**(b) 坐标转换函数**：
- `mm_to_steps(mm, axis)`：根据 axis（'X'/'Y'/'Z'）选择对应常量，返回 `(long)(mm * steps_per_mm)`
- `steps_to_mm(steps, axis)`：逆向转换，返回 `(float)steps / steps_per_mm`

**(c) 边界检查**：
- `scanner_check_bounds(x, y, z)`：检查 x/y/z 是否在各自允许范围内，超出则设置 errorCode 并返回 false

**(d) 电机状态检查**：
- `scanner_all_motors_stopped()`：返回 `!motor1.running && !motor2.running && !motor3.running`

**(e) 路径生成器 `scanner_next_point()`**：
- 点扫模式：仅 1 个点，调用后直接 `state = SCAN_COMPLETED`
- 线扫模式：
  - 沿指定轴递增 `currentPointIndex`
  - 计算沿扫描轴的下一个位置：`pos = start + currentPointIndex × step`
  - 如果 `pos > end`（正向）或 `pos < end`（反向），则完成
- 面扫模式（完整实现见第 4.2 节子阶段 4d）：
  - 蛇形路径：偶数行正序（左→右），奇数行反序（右→左），换行时不重复采集端点
  - 单向路径：每行从左到右，完成后回到左端再走下一行

**(f) 非阻塞状态机 `scanner_tick()`**（在 loop() 中每帧调用）：
```cpp
void scanner_tick() {
  switch (scanTask.state) {
    case SCAN_IDLE: return;
    case SCAN_MOVING:
      if (scanner_all_motors_stopped()) {
        scanTask.dwellStartTime = millis();
        scanTask.state = SCAN_DWELLING;
      }
      // 超时检测
      if (millis() - scanTask.moveStartTime > 10000) {
        scanTask.errorCode = ERR_MOTOR_STALL;
        scanner_send_json("{\"type\":\"scan_error\",\"code\":1,\"msg\":\"motor stall\"}");
        stopAllMotors();
        scanTask.state = SCAN_ABORTED;
      }
      break;
    case SCAN_DWELLING:
      if (millis() - scanTask.dwellStartTime >= scanTask.dwellMs) {
        scanTask.state = SCAN_ACQUIRING;
      }
      break;
    case SCAN_ACQUIRING:
      // 读取 TMR 传感器当前滤波值
      float ch1 = filterCh1.k_est;  // 或调用 tmrReadAndSend 获取
      float ch2 = filterCh2.k_est;
      float ch3 = filterCh3.k_est;
      // 组装并发送 scan_data
      char buf[256];
      snprintf(buf, sizeof(buf),
        "{\"type\":\"scan_data\",\"idx\":%ld,\"x\":%.1f,\"y\":%.1f,\"z\":%.1f,\"ch1\":%.2f,\"ch2\":%.2f,\"ch3\":%.2f}",
        scanTask.currentPointIndex, scanTask.currentX, scanTask.currentY, scanTask.currentZ,
        ch1, ch2, ch3);
      scanner_send_json(buf);
      // 组装并发送 scan_progress
      snprintf(buf, sizeof(buf),
        "{\"type\":\"scan_progress\",\"done\":%ld,\"total\":%ld,\"x\":%.1f,\"y\":%.1f,\"z\":%.1f}",
        scanTask.currentPointIndex + 1, scanTask.totalPoints,
        scanTask.currentX, scanTask.currentY, scanTask.currentZ);
      scanner_send_json(buf);
      scanTask.currentPointIndex++;
      scanTask.state = SCAN_NEXT_POINT;
      break;
    case SCAN_NEXT_POINT:
      scanner_next_point();  // 内部会设置 state = SCAN_MOVING 或 SCAN_COMPLETED
      break;
    case SCAN_PAUSED:
      // 等待 SCAN_RESUME 命令
      break;
    case SCAN_COMPLETED:
    case SCAN_ABORTED:
      // 终态，不做任何事
      break;
  }
}
```

**(g) scanner_start_point/line/area 实现**：
- 每个函数负责：重置 scanTask 结构体 → 填充对应模式的参数 → 校验边界 → 计算 totalPoints → 发送 ack 和 scan_start → 生成第一个路径点 → 启动电机 → 设置 state = SCAN_MOVING

**(h) scanner_abort/pause/resume 实现**：
- abort：立即 stopAllMotors() + lockMotor ×3 + state = SCAN_ABORTED + 发送 scan_aborted
- pause：设置 pauseRequested = true（在 scanner_tick 中当前点完成后生效）
- resume：state = SCAN_NEXT_POINT + 重新开始计时

**文件 3：`src/main.cpp`（修改）**

在现有代码基础上做最小侵入式修改：

**(a) 文件头部**：
```cpp
#include "scanner.h"  // 新增，在现有 #include 之后
```

**(b) `processSerialCommand()` 函数**：
在现有 `if (part1 == "STATUS")` 等分支之后、`else { Serial.println("未知命令..."); }` 之前，新增以下命令分支（参考现有 M1/M2/M3 的解析模式）：

```cpp
  // ========== 新增：扫描自动化命令 ==========
  if (part1 == "SCAN_POINT") {
    // 解析: SCAN_POINT X Y Z DWELL
    // 参数在 part2(原为part2但需重新从空格解析), 实际需调整解析逻辑
    // 或新增统一解析函数 parseScanCommand(cmd)
    ...
    scanner_start_point(x, y, z, dwell);
    return;
  }
  if (part1 == "SCAN_LINE") { ... scanner_start_line(...); return; }
  if (part1 == "SCAN_AREA") { ... scanner_start_area(...); return; }
  if (part1 == "SCAN_ABORT") { scanner_abort(); return; }
  if (part1 == "SCAN_PAUSE") { scanner_pause(); return; }
  if (part1 == "SCAN_RESUME") { scanner_resume(); return; }
  if (part1 == "MOVE_TO") { ... scanner_move_to(...); return; }
  if (part1 == "SET_ZERO") { scanner_set_zero(); return; }
  if (part1 == "HOME") { scanner_home(); return; }
```

> **注意**：SCAN_POINT/LINE/AREA 的参数格式（空格分隔）与现有 `M1 F 步数 速度` 的解析方式不同（后者按空格拆 4 段）。需要在 `processSerialCommand` 中新增一个辅助解析分支，当 `part1` 以 `SCAN_` 开头时，使用按空格 split 的方式直接拆分整个 `cmd` 字符串获取各参数。

**(c) `loop()` 函数**：
在现有 `runMotorPulse(motor3);` 之后，追加一行：
```cpp
  scanner_tick();  // 非阻塞扫描状态机
```

**(d) `setup()` 函数**：
在 BLE 初始化之后，追加：
```cpp
  scanner_init();
```

**(e) `scanner_init()` 实现**（在 scanner.cpp 中）：
```cpp
void scanner_init() {
  memset(&scanTask, 0, sizeof(scanTask));
  scanTask.state = SCAN_IDLE;
  scanTask.mode = MODE_POINT;
  scanTask.dwellMs = DWELL_DEFAULT_MS;
  scanTask.homeX = 0; scanTask.homeY = 0; scanTask.homeZ = 0;
  Serial.println("[SCAN] 扫描模块已初始化");
}
```

---

#### T03：上位机扫描引擎 — 路径规划 + 状态管理

**前置条件**：T01（scanTypes.ts 类型定义必须完成）

**目标**：实现前端扫描状态机 Vue Composable，包含参数校验、指令生成、全生命周期管理和自动进度计算。

**涉及文件与具体改动**：

**文件 1：`src/core/scanPlanner.ts`（新建）**

四个核心导出函数：

```typescript
// (1) 参数校验
export function validateParams(
  mode: ScanMode,
  params: ScanParams
): ValidationResult {
  const errors: string[] = [];
  switch (mode) {
    case 'point': {
      const p = params as PointScanParams;
      if (p.x < 0 || p.x > 300) errors.push('X 坐标超出范围 (0~300mm)');
      if (p.y < 0 || p.y > 100) errors.push('Y 坐标超出范围 (0~100mm)');
      if (p.z < 0.1 || p.z > 10) errors.push('Z 高度超出范围 (0.1~10mm)');
      if (p.dwellMs < 100 || p.dwellMs > 30000) errors.push('停留时间超出范围 (100~30000ms)');
      break;
    }
    case 'line': {
      const p = params as LineScanParams;
      if (p.step < 0.1) errors.push('步长不能小于 0.1mm');
      if (p.speed < 1 || p.speed > 100) errors.push('速度超出范围 (1~100mm/s)');
      if (p.z < 0.1 || p.z > 10) errors.push('Z 高度超出范围 (0.1~10mm)');
      if (p.start === p.end) errors.push('起点与终点不能相同');
      if ((p.end - p.start) * (p.end > p.start ? 1 : -1) < p.step)
        errors.push('步长大于扫描范围');
      break;
    }
    case 'area': {
      const p = params as AreaScanParams;
      if (p.width <= 0 || p.height <= 0) errors.push('区域尺寸必须大于 0');
      if (p.stepX < 0.1 || p.stepY < 0.1) errors.push('步长不能小于 0.1mm');
      if (p.speed < 1 || p.speed > 100) errors.push('速度超出范围 (1~100mm/s)');
      if (p.z < 0.1 || p.z > 10) errors.push('Z 高度超出范围 (0.1~10mm)');
      break;
    }
  }
  return { valid: errors.length === 0, errors };
}

// (2) 计算总点数
function calcTotalPoints(mode: ScanMode, params: ScanParams): number {
  switch (mode) {
    case 'point': return 1;
    case 'line': {
      const p = params as LineScanParams;
      return Math.ceil(Math.abs(p.end - p.start) / p.step) + 1;
    }
    case 'area': {
      const p = params as AreaScanParams;
      const cols = Math.ceil(p.width / p.stepX) + 1;
      const rows = Math.ceil(p.height / p.stepY) + 1;
      return cols * rows;
    }
  }
}

// (3) 规划扫描任务
export function planTask(mode: ScanMode, params: ScanParams): ScanTask {
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `scan_${Date.now()}`,
    mode,
    params,
    totalPoints: calcTotalPoints(mode, params),
    createdAt: Date.now(),
  };
}

// (4) 生成 MCU 指令字符串
export function generateScanCommand(task: ScanTask): string {
  switch (task.mode) {
    case 'point': {
      const p = task.params as PointScanParams;
      return `SCAN_POINT ${p.x} ${p.y} ${p.z} ${p.dwellMs}`;
    }
    case 'line': {
      const p = task.params as LineScanParams;
      return `SCAN_LINE ${p.axis} ${p.start} ${p.end} ${p.step} ${p.speed} ${p.z}`;
    }
    case 'area': {
      const p = task.params as AreaScanParams;
      const modeFlag = p.pathMode === 'serpentine' ? 0 : 1;
      return `SCAN_AREA ${p.x0} ${p.y0} ${p.width} ${p.height} ${p.stepX} ${p.stepY} ${p.speed} ${modeFlag} ${p.z}`;
    }
  }
}
```

**文件 2：`src/core/scanEngine.ts`（新建）**

Vue Composable 实现：

```typescript
import { reactive, readonly } from 'vue';
import type { ScanRuntime, ScanTask, ScanParams, ScanMode } from './scanTypes';
import { ScanEngineState } from './scanTypes';
import { validateParams, planTask, generateScanCommand } from './scanPlanner';

export function useScanEngine() {
  // 响应式运行时状态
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
  });

  let _device: any = null;
  let _elapsedTimer: ReturnType<typeof setInterval> | null = null;

  function _startTimer() {
    _elapsedTimer = setInterval(() => {
      if (runtime.startedAt) {
        runtime.elapsedMs = Date.now() - runtime.startedAt;
        if (runtime.currentPointIndex > 0) {
          runtime.pointsPerSecond =
            +(runtime.currentPointIndex / (runtime.elapsedMs / 1000)).toFixed(1);
          const remaining = runtime.task!.totalPoints - runtime.currentPointIndex;
          runtime.estimatedRemainingMs =
            runtime.pointsPerSecond > 0
              ? Math.round((remaining / runtime.pointsPerSecond) * 1000)
              : 0;
        }
      }
    }, 500);
  }

  function _stopTimer() {
    if (_elapsedTimer) { clearInterval(_elapsedTimer); _elapsedTimer = null; }
  }

  function _registerCallbacks(device: any) {
    device.onScanStart?.((frame: any) => {
      runtime.state = ScanEngineState.RUNNING;
      runtime.startedAt = Date.now();
      _startTimer();
    });

    device.onScanData?.((frame: any) => {
      runtime.collectedPoints.push({
        index: frame.idx,
        x: frame.x, y: frame.y, z: frame.z,
        ch1: frame.ch1, ch2: frame.ch2, ch3: frame.ch3,
        timestamp: runtime.elapsedMs,
      });
    });

    device.onScanProgress?.((frame: any) => {
      runtime.currentPointIndex = frame.done;
    });

    device.onScanComplete?.(() => {
      runtime.state = ScanEngineState.COMPLETED;
      _stopTimer();
    });

    device.onScanPaused?.((frame: any) => {
      runtime.state = ScanEngineState.PAUSED;
      runtime.currentPointIndex = frame.at_point;
      _stopTimer();
    });

    device.onScanAborted?.((frame: any) => {
      runtime.state = ScanEngineState.ABORTED;
      runtime.currentPointIndex = frame.at_point;
      _stopTimer();
    });

    device.onScanError?.((frame: any) => {
      runtime.state = ScanEngineState.ERROR;
      runtime.error = frame.msg;
      _stopTimer();
    });
  }

  function start(mode: ScanMode, params: ScanParams, device: any) {
    // 校验参数
    const validation = validateParams(mode, params);
    if (!validation.valid) {
      runtime.state = ScanEngineState.ERROR;
      runtime.error = validation.errors.join('; ');
      return;
    }

    // 规划任务
    runtime.state = ScanEngineState.PLANNING;
    runtime.task = planTask(mode, params);
    runtime.collectedPoints = [];
    runtime.currentPointIndex = 0;
    runtime.error = null;
    _device = device;

    // 注册回调
    _registerCallbacks(device);

    // 生成并发送命令
    const cmd = generateScanCommand(runtime.task);
    device.sendScanCommand(cmd);
  }

  function pause() { _device?.sendScanCommand('SCAN_PAUSE'); }
  function resume() { _device?.sendScanCommand('SCAN_RESUME'); _startTimer(); }
  function abort() { _device?.sendScanCommand('SCAN_ABORT'); }
  function reset() {
    _stopTimer();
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
    });
  }

  return {
    runtime: readonly(runtime) as ScanRuntime,
    start, pause, resume, abort, reset,
  };
}
```

---

#### T04：扫描控制 UI — 操作面板 + 进度可视化 + 主应用集成

**前置条件**：T01（类型 + 通信 + 参数面板）、T03（扫描引擎）

**目标**：提供完整的扫描操作 UI 面板；将扫描引擎集成到主应用中，实现扫描数据到可视化面板的实时路由。

**涉及文件与具体改动**：

**文件 1：`src/components/PanelScanControl.vue`（新建）**

完整 Vue 3 SFC 组件：

- **Props**：
  - `engine: ReturnType<typeof useScanEngine>` — 扫描引擎实例
  - `connected: boolean` — 设备是否已连接

- **模板结构**：
  - 状态指示灯行：`<span class="status-dot">` + 状态文字（空闲/运行中/已暂停/已完成/已中止/错误）
  - 任务信息行：扫描模式标签、总点数
  - 进度条：`<div class="progress-bar">` 内含 `<div class="progress-fill">`，宽度百分比绑定，颜色根据状态变化
  - 进度数字：`1,200 / 64,561 (1.9%)`
  - 实时数据行：当前坐标 (X, Y, Z)、采集速率（点/秒）、已用时间、预估剩余时间
  - 按钮组：
    - "开始扫描"（`engine.runtime.state === 'idle' && connected` 时可用，绿色）
    - "暂停"（`state === 'running'` 时显示，黄色）
    - "继续"（`state === 'paused'` 时显示，绿色）
    - "中止"（`state === 'running' || state === 'paused'` 时显示，红色）
    - "重置"（`state === 'completed' || state === 'aborted' || state === 'error'` 时显示）
  - 中止按钮点击后弹出确认对话框（`confirm('确定要中止当前扫描吗？已采集的数据将保留。')`）

- **Emit**：
  - `start-scan` — 携带当前 PanelScanParams 中的模式+参数
  - 内部直接调用 engine 的 pause/resume/abort/reset 方法

- **样式**：遵循现有项目的暗色科技风（CSS 变量 var(--bg) / var(--accent) / var(--border) 等）

**文件 2：`src/App.vue`（修改）**

在现有代码基础上做以下修改：

**(a) 引入新依赖**：
```typescript
import { useScanEngine } from './core/scanEngine';
import PanelScanControl from './components/PanelScanControl.vue';
```

**(b) 实例化扫描引擎**：
```typescript
const scanEngine = useScanEngine();
```

**(c) 模板修改**：
在左栏 `PanelScanParams` 和 `PanelConnection` 之间插入：
```html
<PanelScanControl
  :engine="scanEngine"
  :connected="device.state.status === 'connected'"
  @start-scan="onStartScan"
/>
```

**(d) 新增事件处理**：
```typescript
function onStartScan(params: ScanParams) {
  // 从 PanelScanParams 的 emit 获取当前模式
  const mode = scanMode.value === '单点' ? 'point'
    : scanMode.value === '线扫' ? 'line' : 'area';
  scanEngine.start(mode, params, device);
}
```

**(e) `tick()` 循环修改**：
在已连接模式的分支中，新增：
```typescript
// 扫描数据 → 热力图增量更新
if (scanEngine.runtime.collectedPoints.length > 0) {
  const pts = scanEngine.runtime.collectedPoints;
  // 取最近 1000 个点更新热力图（避免性能问题）
  const recent = pts.slice(-1000);
  // 转换为 heatData 格式
  const maxCh = Math.max(...recent.map(p => Math.max(Math.abs(p.ch1), Math.abs(p.ch2), Math.abs(p.ch3))));
  heatData.value = {
    rows: 1, cols: recent.length,
    data: recent.map((p, i) => [i, 0, +(maxCh > 0 ? Math.abs(p.ch1) / maxCh * 10 : 0).toFixed(2)]),
  };
}
```

**(f) `clearSimulationData()` 修改**：
追加调用：
```typescript
scanEngine.reset();
```

**(g) `doSaveRecord()` 修改**：
在保存对象中追加：
```typescript
scanDataPoints: scanEngine.runtime.collectedPoints.slice(0, 500), // 仅保存前 500 点避免存储溢出
totalScanPoints: scanEngine.runtime.collectedPoints.length,
```

---

#### T05：端到端联调 — 命令闭环 + 数据链路验证 + 异常处理

**前置条件**：T02（下位机模块）、T03（上位机引擎）、T04（UI 集成）全部完成

**目标**：验证上位机→BLE→下位机→BLE→上位机的完整扫描闭环；修复集成过程中发现的问题；完善异常处理。

**涉及文件与具体改动**：

**文件 1：`src/deviceBridge.js`（修改）**

联调阶段发现和修复的问题：
- 增加 BLE 发送确认超时：`sendScanCommand` 发送后 3 秒内未收到 ack 帧，触发 `onScanError({ code: -1, msg: '命令发送超时，请检查设备连接' })`
- 增强 `_parseFrame` 的 JSON 解析容错：`try { JSON.parse } catch { return }`，防止畸形帧导致崩溃
- 增加 `state.lastScanData` 响应式属性，存储最新一条 scan_data 帧，方便 UI 实时显示

**文件 2：`src/scanner.cpp`（修改）**

联调阶段发现和修复的问题：
- **坐标转换精度校准**：通过实测验证 `STEPS_PER_MM_X/Y/Z` 的实际值，可能需要调整为如 85.3 等非整数。建议增加一个校准模式，通过 BLE 发送 `CALIBRATE X 100` 命令让电机移动 100mm，然后用卡尺实测并反算。
- **看门狗保护完善**：SCAN_MOVING 状态中增加超时检测阈值可配置（默认 10 秒），超时不仅上报 error 还会尝试 unlockMotor 防止烧驱动器。
- **采集时序优化**：在 SCAN_ACQUIRING 中，确保 ADC 读数时电机已完全停稳。建议在 MOVING→DWELLING 的检测中增加一个额外的确认脉冲（检查 motorX.running 连续 3 次 tick 都为 false 才判定停止）。
- **BLE 节流**：如果 scan_data 和 scan_progress 帧发送过于密集导致丢包，考虑在 scanner_tick 中增加最小发送间隔（如 50ms）。

**文件 3：`src/main.cpp`（修改）**

联调阶段发现和修复的问题：
- 确保 `scanner_tick()` 的执行优先级：必须在 `runMotorPulse(motor1/2/3)` 之后、但在 `tmrReadAndSend()` 之前调用，因为 scanner_tick 的 SCAN_ACQUIRING 状态需要读取 TMR 的最新滤波值（这些值由 tmrReadAndSend 持续更新）。
- BLE 带宽测试：在扫描密集上报（如 step=0.1mm 的高速扫描）时，验证 BLE NOTIFY 不丢帧。如果丢帧严重，考虑增加 scan_data 的批量发送（每 5 个点合并为一次 NOTIFY）。

**联调测试用例**：

| 序号 | 测试场景 | 操作步骤 | 预期结果 |
|------|----------|----------|----------|
| 1 | 点扫基本功能 | 输入 (50, 40, 1.5, 2000)，点击开始 | 电机移动到 (50,40,1.5)，停留 2s，收到 1 帧 scan_data，状态显示"完成" |
| 2 | 线扫基本功能 | X 轴 0→200, step=5, speed=20, Z=1.0 | 收到 41 帧 scan_data，坐标递增 5mm/帧，进度条正确 |
| 3 | 面扫蛇形路径 | 50×30mm, step=5mm, 蛇形 | 路径方向交替（奇数行反向），总帧数 = 11×7 = 77，坐标覆盖完整区域 |
| 4 | 面扫单向路径 | 同上参数，改为单向 | 每行从左到右，帧数相同，但 X 坐标每行都从 0 开始 |
| 5 | 暂停/恢复 | 面扫中途暂停，等待 5 秒，恢复 | 暂停时收到 scan_paused 帧，恢复后从断点继续，总帧数不变 |
| 6 | 紧急中止 | 面扫中途点击中止 | 电机立即停转并锁轴，收到 scan_aborted 帧，上位机保留已采集部分数据 |
| 7 | 参数非法 | 输入 X=500（超出行程） | validateParams 返回 error，scanEngine 状态变为 ERROR 并显示错误信息，不发送命令 |
| 8 | 断连保护 | 扫描中关闭 ESP32 电源 | BLE 断开 → deviceBridge 检测到断连 → clearSimulationData() → scanEngine.reset()，UI 回到空闲状态 |
| 9 | 手动干预 | 扫描中用 M1 F 命令手动移动电机 | 手动命令优先执行，但 scanner 模块会检测到电机被外部移动，可能造成坐标偏差。建议在扫描中禁用直接电机命令（或在 scanTask.state != IDLE 时拒绝 M1/M2/M3 运动命令） |

### 5.5 跨模块约定（共享知识）

以下约定供所有开发者（前端 + 嵌入式）参考，确保上下位机实现一致：

```
█ 通信协议
- 所有 BLE 数据帧统一以 \r\n 分隔（与现有协议完全一致）
- JSON 帧使用 "type" 字段区分消息类别
- type 可选值：ack / scan_start / scan_progress / scan_data /
              scan_complete / scan_paused / scan_aborted /
              scan_error / move_done
- 命令帧为纯文本，空格分隔参数（如 "SCAN_AREA 0 0 200 80 0.5 0.5 20 0 1.0"）

█ 单位与精度
- 坐标单位：mm，保留 1 位小数（sprintf %.1f / Number.toFixed(1)）
- TMR 数据单位：mV，保留 2 位小数（sprintf %.2f / Number.toFixed(2)）
- 时间单位：ms（毫秒），使用 unsigned long (millis()) / number (Date.now())
- 点序号 index 从 0 开始

█ 状态常量（上下位机保持一致）
- SCAN_IDLE = 0, SCAN_MOVING = 1, SCAN_DWELLING = 2
- SCAN_ACQUIRING = 3, SCAN_NEXT_POINT = 4, SCAN_PAUSED = 5
- SCAN_COMPLETED = 6, SCAN_ABORTED = 7

█ 面扫路径模式
- MODE = 0 → 蛇形（serpentine）：偶数行正序，奇数行反序
- MODE = 1 → 单向（unidirectional）：每行从左到右，换行时回到 X0

█ 坐标系
- 以 SET_ZERO 设定的原点为参考
- X 轴：扫描台长边，M1 电机
- Y 轴：扫描台短边，M2 电机
- Z 轴：传感器提离高度，M3 电机
```

### 5.6 关键设计决策与理由

| 决策点 | 选择方案 | 核心理由 |
|--------|----------|----------|
| 路径规划位置 | **下位机（ESP32-S3）自主生成** | 面扫 64,000 点 × 每次坐标下发 20ms BLE WRITE ≈ 21 分钟纯通信开销。下位机自主执行将通信从 N 次 WRITE 降为 1 次，效率提升约 2000 倍 |
| 采集触发方式 | **下位机到位后自动触发** | 消除 BLE 往返延迟（≈20ms/次），确保采集时机与机械稳定同步。上位机仅被动接收数据 |
| 多轴同步运动 | **复用现有非阻塞独立脉冲** | 现有 `runMotorPulse()` 机制已支持三轴同时独立运动，无需引入 RTOS 或定时器中断，代码改动最小 |
| 暂停粒度 | **点级暂停（完成当前点后）** | 保证单个采集点的数据完整性（不会出现半采集的脏数据），恢复后从下一个点无缝继续 |
| 坐标系原点 | **SET_ZERO 软件归零** | 无需机械限位开关硬件，降低物料成本。操作前手动对位后一键设原点，灵活适应不同工件 |
| 上位机依赖 | **零新增第三方包** | 现有 Vue3 + ECharts 完全满足；新功能全部使用纯 TypeScript + Composition API，避免引入新的构建和兼容性问题 |
| 下位机依赖 | **零新增 Arduino 库** | 现有 BLEDevice + ADS1115 + U8g2 完全满足；新功能全部使用纯 C++ 实现，避免库版本冲突 |

---

> **文档结束** — 高见远 (Bob)，2025-07-15  
> 本文档包含三维磁探伤扫描台自动扫描功能的完整架构设计，共 5 章。  
> 上位机项目：`C:/Users/liu/Desktop/__pycache__/mfl-web/`  
> 下位机项目：`D:/develop/code/MCU/VScode/platformlo/esp32-s3/jingsai/`
