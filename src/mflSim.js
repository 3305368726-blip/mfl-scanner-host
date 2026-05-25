/**
 * MFL 数据模拟器 + 信号处理算法库
 * 双极偶极漏磁信号模型 + 完整特征提取
 */

const X_POINTS = 500
export const X = Array.from({ length: X_POINTS }, (_, i) => (i / (X_POINTS - 1)) * 200)

export const DEFECTS = [
  { pos: 45,  amp: 5.2,  w: 5, label: '缺陷A' },
  { pos: 102, amp: 22.0, w: 6, label: '缺陷B（最大）' },
  { pos: 158, amp: 7.1,  w: 5, label: '缺陷C' },
]

function gaussian(x, pos, w) {
  return Math.exp(-((x - pos) ** 2) / (2 * w * w))
}

function dipole(x, amp, pos, w) {
  const g = gaussian(x, pos, w)
  const dg = -(x - pos) / (w * w) * g
  return { bx: amp * g, by: amp * 0.7 * dg }
}

export function liveSignal(phase = 0) {
  const Bx = new Array(X_POINTS)
  const By = new Array(X_POINTS)
  const Bm = new Array(X_POINTS)
  for (let i = 0; i < X_POINTS; i++) {
    const x = X[i]
    let bx = 0, by = 0
    for (const d of DEFECTS) {
      const r = dipole(x, d.amp, d.pos, d.w)
      bx += r.bx
      by += r.by
    }
    const noise = () => (Math.random() - 0.5) * 0.36
    const drift = 0.25 * Math.sin(2 * Math.PI * x / 80 + phase)
    Bx[i] = bx + noise() + drift
    By[i] = by + noise() * 0.67
    Bm[i] = Math.sqrt(Bx[i] ** 2 + By[i] ** 2)
  }
  return { Bx, By, Bm }
}

export function heatmapData() {
  const rows = 40, cols = 100
  const data = []
  for (let r = 0; r < rows; r++) {
    const y = (r / (rows - 1)) * 80
    for (let c = 0; c < cols; c++) {
      const x = (c / (cols - 1)) * 200
      let z = 0
      for (const d of DEFECTS) {
        const r2 = ((x - d.pos) ** 2) / (d.w * 18) + ((y - 40) ** 2) / (d.w * 28)
        z += d.amp * Math.exp(-r2)
      }
      z += (Math.random() - 0.5) * 0.5
      data.push([c, r, +z.toFixed(2)])
    }
  }
  return { rows, cols, data }
}

export function repeatability(n = 10) {
  return Array.from({ length: n }, () => 18.72 + (Math.random() - 0.5) * 0.76)
}

export function calibrationData() {
  const depths = Array.from({ length: 28 }, (_, i) => +(0.2 + i * (5.8 / 27)).toFixed(2))
  const Bvals  = depths.map(d => +(41.23 * Math.exp(-0.62 * d) + (Math.random() - 0.5) * 1.2).toFixed(2))
  const fd     = Array.from({ length: 200 }, (_, i) => +(0.1 + i * (6.1 / 199)).toFixed(2))
  const fB     = fd.map(d => +(41.23 * Math.exp(-0.62 * d)).toFixed(2))
  return { depths, Bvals, fd, fB }
}

// ──────────── 信号处理算法 ────────────

/** 低通滤波（均值滑窗） */
export function lowpassFilter(signal, windowSize = 5) {
  const out = new Array(signal.length)
  const half = Math.floor(windowSize / 2)
  for (let i = 0; i < signal.length; i++) {
    let sum = 0, count = 0
    for (let j = Math.max(0, i - half); j <= Math.min(signal.length - 1, i + half); j++) {
      sum += signal[j]; count++
    }
    out[i] = sum / count
  }
  return out
}

/** 移动中值滤波 */
export function medianFilter(signal, windowSize = 5) {
  const out = new Array(signal.length)
  const half = Math.floor(windowSize / 2)
  for (let i = 0; i < signal.length; i++) {
    const win = []
    for (let j = Math.max(0, i - half); j <= Math.min(signal.length - 1, i + half); j++) {
      win.push(signal[j])
    }
    win.sort((a, b) => a - b)
    out[i] = win[Math.floor(win.length / 2)]
  }
  return out
}

/** 高斯平滑（近似小波去噪） */
export function gaussianSmooth(signal, sigma = 3) {
  const kernelSize = Math.ceil(sigma * 3) * 2 + 1
  const half = Math.floor(kernelSize / 2)
  const kernel = []
  let ksum = 0
  for (let i = 0; i < kernelSize; i++) {
    const x = i - half
    const val = Math.exp(-(x * x) / (2 * sigma * sigma))
    kernel.push(val)
    ksum += val
  }
  kernel.forEach((v, i) => { kernel[i] = v / ksum })

  const out = new Array(signal.length)
  for (let i = 0; i < signal.length; i++) {
    let sum = 0
    for (let j = 0; j < kernelSize; j++) {
      const idx = i - half + j
      if (idx >= 0 && idx < signal.length) sum += signal[idx] * kernel[j]
      else sum += signal[Math.max(0, Math.min(signal.length - 1, idx))] * kernel[j]
    }
    out[i] = sum
  }
  return out
}

/** 峰值检测 — 返回峰值列表 [{x, val, idx}] */
export function detectPeaks(signal, xs, minAmp = 2.0, minDist = 15) {
  const peaks = []
  for (let i = 1; i < signal.length - 1; i++) {
    if (signal[i] > signal[i - 1] && signal[i] > signal[i + 1] && signal[i] > minAmp) {
      peaks.push({ idx: i, x: xs[i], val: signal[i] })
    }
  }
  // 最小距离去重
  const filtered = []
  for (const p of peaks.sort((a, b) => b.val - a.val)) {
    if (!filtered.some(f => Math.abs(f.x - p.x) < minDist)) filtered.push(p)
  }
  return filtered.sort((a, b) => a.x - b.x)
}

/** 特征提取 — 对信号做全面特征分析 */
export function extractFeatures(signal, xs) {
  if (!signal || signal.length === 0) return null
  const max = Math.max(...signal)
  const min = Math.min(...signal)
  const mean = signal.reduce((a, b) => a + b, 0) / signal.length
  const std = Math.sqrt(signal.reduce((a, b) => a + (b - mean) ** 2, 0) / signal.length)
  const ppv = max - min  // 峰峰值

  // 峰值位置
  const maxIdx = signal.indexOf(max)
  const peakX = xs[maxIdx]

  // 半高宽 FWHM（在峰的左右找 max/2 的过零点）
  let fwhm = 0
  const halfMax = max / 2
  let leftIdx = maxIdx, rightIdx = maxIdx
  for (let i = maxIdx; i >= 0; i--) { if (signal[i] < halfMax) { leftIdx = i; break } }
  for (let i = maxIdx; i < signal.length; i++) { if (signal[i] < halfMax) { rightIdx = i; break } }
  fwhm = xs[rightIdx] - xs[leftIdx]

  // 信噪比 SNR（dB）
  const noiseStd = std < 0.01 ? 0.01 : std
  const snr = 20 * Math.log10(max / noiseStd)

  return { max, min, mean, std, ppv, peakX, fwhm, snr }
}

/** 从峰值通过标定曲线反演深度 */
export function invertDepth(peakVal, A = 41.23, k = 0.62) {
  if (peakVal <= 0) return 0
  const depth = -Math.log(peakVal / A) / k
  return Math.max(0, +depth.toFixed(3))
}

/** 宽度估算（从FWHM） */
export function invertWidth(fwhm, liftoff = 1.0) {
  // 简化模型：w ≈ FWHM - 2*liftoff
  return Math.max(0, +(fwhm - 2 * liftoff).toFixed(2))
}

/** 合成不确定度计算 */
export function calcUncertainty({ repeatVals = [], liftoffUnc = 0.05, posUnc = 0.1, elecUnc = 0.1 }) {
  const n = repeatVals.length || 1
  const mean = repeatVals.reduce((a, b) => a + b, 0) / n
  const std = n > 1
    ? Math.sqrt(repeatVals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1))
    : 0
  const uA = std / Math.sqrt(n)    // A类不确定度
  const uB = Math.sqrt(liftoffUnc ** 2 + posUnc ** 2 + elecUnc ** 2) / Math.sqrt(3)  // B类
  const uc = Math.sqrt(uA ** 2 + uB ** 2)  // 合成
  const uExp = 2 * uc  // 扩展（k=2）
  return { mean: +mean.toFixed(4), std: +std.toFixed(4), uA: +uA.toFixed(4), uB: +uB.toFixed(4), uc: +uc.toFixed(4), uExp: +uExp.toFixed(4) }
}

/** 分辨率检测 — 对不同深度的信号做线性拟合，返回检出限 */
export function resolutionAnalysis(depths = null, signals = null) {
  // 默认模拟数据
  if (!depths || !signals) {
    depths  = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0]
    signals = depths.map(d => +(41.23 * Math.exp(-0.62 * d) + (Math.random() - 0.5) * 0.8).toFixed(3))
  }
  // 最小二乘线性拟合（对 log(signal) vs depth 做线性）
  const logS = signals.map(v => Math.log(v))
  const n = depths.length
  const sx = depths.reduce((a, b) => a + b, 0)
  const sy = logS.reduce((a, b) => a + b, 0)
  const sxy = depths.reduce((a, d, i) => a + d * logS[i], 0)
  const sx2 = depths.reduce((a, d) => a + d * d, 0)
  const slope = (n * sxy - sx * sy) / (n * sx2 - sx * sx)
  const intercept = (sy - slope * sx) / n
  // 检出限（信号 = 噪声3倍时的深度）
  const noiseLvl = 0.5  // mT 噪声估计
  const detectionLimit = (Math.log(3 * noiseLvl) - intercept) / slope
  const r2 = (() => {
    const yMean = sy / n
    const ssTot = logS.reduce((a, v) => a + (v - yMean) ** 2, 0)
    const ssRes = logS.reduce((a, v, i) => a + (v - (slope * depths[i] + intercept)) ** 2, 0)
    return 1 - ssRes / ssTot
  })()
  return {
    depths, signals,
    slope: +slope.toFixed(4),
    intercept: +intercept.toFixed(4),
    r2: +r2.toFixed(4),
    detectionLimit: +Math.abs(detectionLimit).toFixed(3),
    fittedSignals: depths.map(d => +Math.exp(slope * d + intercept).toFixed(3))
  }
}

/** 方向性分析 — 比较两正交方向的信号幅值，判断缺陷走向 */
export function directionalAnalysis(bx, by) {
  const bxPeak = Math.max(...bx.map(Math.abs))
  const byPeak = Math.max(...by.map(Math.abs))
  const ratio = bxPeak / (byPeak + 0.001)
  let direction = '不确定'
  if (ratio > 2.0) direction = '横向裂纹（⊥ 磁化方向）'
  else if (ratio < 0.5) direction = '纵向裂纹（‖ 磁化方向）'
  else direction = '斜向裂纹（约45°）'
  return { bxPeak: +bxPeak.toFixed(3), byPeak: +byPeak.toFixed(3), ratio: +ratio.toFixed(3), direction }
}
