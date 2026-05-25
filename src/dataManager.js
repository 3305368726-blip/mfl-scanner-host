/**
 * 数据存储管理器 — 保存/加载/导出原始扫描数据和分析结果
 * 使用 localStorage 作为本地存储
 */

const STORAGE_KEY = 'mfl_scan_history'
const MAX_RECORDS = 50

/** 生成扫描记录 ID */
function genId() {
  return 'scan_' + Date.now() + '_' + Math.floor(Math.random() * 10000)
}

/** 获取所有历史记录（不含信号数据，仅摘要） */
export function getHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    return JSON.parse(raw).map(r => ({
      id: r.id,
      timestamp: r.timestamp,
      label: r.label,
      scanMode: r.scanMode,
      peakVal: r.peakVal,
      defectCount: r.defectCount,
      scanRange: r.scanRange,
      hasData: true,
    }))
  } catch { return [] }
}

/** 保存一条扫描记录（含完整数据） */
export function saveRecord(record) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const list = raw ? JSON.parse(raw) : []
    const newRec = { id: genId(), timestamp: new Date().toISOString(), ...record }
    list.unshift(newRec)
    if (list.length > MAX_RECORDS) list.splice(MAX_RECORDS)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
    return newRec.id
  } catch (e) {
    console.error('保存失败:', e)
    return null
  }
}

/** 加载某条记录的完整数据 */
export function loadRecord(id) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw).find(r => r.id === id) || null
  } catch { return null }
}

/** 删除记录 */
export function deleteRecord(id) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const list = JSON.parse(raw).filter(r => r.id !== id)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {}
}

/** 清空所有记录 */
export function clearHistory() {
  localStorage.removeItem(STORAGE_KEY)
}

/** 导出当前扫描数据为 CSV 格式并触发下载 */
export function exportCSV(xs, bx, by, bm, filename = 'mfl_scan.csv') {
  const rows = ['X(mm),Bx(mT),By(mT),|B|(mT)']
  for (let i = 0; i < xs.length; i++) {
    rows.push(`${xs[i].toFixed(2)},${bx[i].toFixed(4)},${by[i].toFixed(4)},${bm[i].toFixed(4)}`)
  }
  downloadText(rows.join('\n'), filename, 'text/csv;charset=utf-8;')
}

/** 导出 JSON 格式 */
export function exportJSON(data, filename = 'mfl_data.json') {
  downloadText(JSON.stringify(data, null, 2), filename, 'application/json')
}

/** 导出分析报告为 HTML（可在浏览器打印为 PDF） */
export function exportReportHTML(reportData) {
  const {
    timestamp, scanMode, scanRange, stepSize, speed,
    channel, gain, liftoff,
    peakVal, ppv, snr, fwhm, peakX,
    estDepth, estWidth, direction,
    defects,
    mean, std, uA, uB, uc, uExp,
    r2FitLabel, detectionLimit,
  } = reportData

  const defectRows = (defects || []).map(d =>
    `<tr><td>${d.label}</td><td>${d.x?.toFixed(1) || '-'} mm</td><td>${d.val?.toFixed(2) || '-'} mT</td></tr>`
  ).join('')

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>MFL检测报告 - ${timestamp}</title>
<style>
body { font-family: 'Microsoft YaHei', Arial, sans-serif; margin: 30px; color: #222; }
h1 { font-size: 22px; color: #1a4070; border-bottom: 2px solid #1a4070; padding-bottom: 8px; }
h2 { font-size: 15px; color: #1a4070; margin-top: 24px; }
table { border-collapse: collapse; width: 100%; margin-top: 8px; font-size: 13px; }
th { background: #1a4070; color: white; padding: 6px 10px; text-align: left; }
td { border: 1px solid #ccc; padding: 5px 10px; }
tr:nth-child(even) { background: #f5f8ff; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 3px; font-size: 12px; font-weight: bold; }
.badge-red { background: #ffecec; color: #c0392b; border: 1px solid #c0392b; }
.footer { margin-top: 40px; font-size: 11px; color: #888; border-top: 1px solid #ccc; padding-top: 8px; }
@media print { body { margin: 15px; } }
</style>
</head>
<body>
<h1>🔍 磁探伤（MFL）智能检测报告</h1>
<p>生成时间：${timestamp || new Date().toLocaleString('zh-CN')}</p>

<h2>一、测试参数</h2>
<table>
<tr><th>参数</th><th>值</th><th>参数</th><th>值</th></tr>
<tr><td>扫描模式</td><td>${scanMode || '-'}</td><td>扫描范围</td><td>${scanRange || '-'}</td></tr>
<tr><td>步进尺寸</td><td>${stepSize || '-'} mm</td><td>扫描速度</td><td>${speed || '-'} mm/s</td></tr>
<tr><td>传感器通道</td><td>${channel || '-'}</td><td>放大增益</td><td>${gain || '-'} dB</td></tr>
<tr><td>提离距离</td><td>${liftoff || '-'} mm</td><td>检测日期</td><td>${new Date().toLocaleDateString('zh-CN')}</td></tr>
</table>

<h2>二、特征提取结果</h2>
<table>
<tr><th>参数</th><th>值</th><th>参数</th><th>值</th></tr>
<tr><td>最大峰值 |B|max</td><td>${(+peakVal || 0).toFixed(3)} mT</td><td>峰峰值 (P-P)</td><td>${(+ppv || 0).toFixed(3)} mT</td></tr>
<tr><td>信噪比 (SNR)</td><td>${(+snr || 0).toFixed(1)} dB</td><td>半峰宽 (FWHM)</td><td>${(+fwhm || 0).toFixed(2)} mm</td></tr>
<tr><td>峰值位置</td><td>X = ${(+peakX || 0).toFixed(1)} mm</td><td>缺陷走向</td><td>${direction || '-'}</td></tr>
</table>

<h2>三、缺陷参数反演</h2>
<table>
<tr><th>参数</th><th>估算值</th><th>方法</th></tr>
<tr><td>裂纹深度</td><td>${(+estDepth || 0).toFixed(3)} mm</td><td>指数衰减标定曲线反演</td></tr>
<tr><td>裂纹宽度</td><td>${(+estWidth || 0).toFixed(2)} mm</td><td>基于半高宽估算（FWHM-2h₀）</td></tr>
</table>

<h2>四、检出缺陷列表</h2>
<table>
<tr><th>编号</th><th>位置 (X)</th><th>峰值</th></tr>
${defectRows || '<tr><td colspan="3">未检出明显缺陷</td></tr>'}
</table>

<h2>五、不确定度分析</h2>
<table>
<tr><th>分量</th><th>值</th></tr>
<tr><td>平均值 (x̄)</td><td>${(+mean || 0).toFixed(4)} mT</td></tr>
<tr><td>标准偏差 (s)</td><td>${(+std || 0).toFixed(4)} mT</td></tr>
<tr><td>A类不确定度 (uA)</td><td>${(+uA || 0).toFixed(4)} mT</td></tr>
<tr><td>B类不确定度 (uB)</td><td>${(+uB || 0).toFixed(4)} mT</td></tr>
<tr><td>合成不确定度 (uc)</td><td>${(+uc || 0).toFixed(4)} mT</td></tr>
<tr><td>扩展不确定度 (k=2)</td><td><span class="badge badge-red">U = ${(+uExp || 0).toFixed(4)} mT</span></td></tr>
</table>

<h2>六、分辨率分析</h2>
<table>
<tr><th>参数</th><th>值</th></tr>
<tr><td>拟合优度 (R²)</td><td>${r2FitLabel || '-'}</td></tr>
<tr><td>最小检出深度</td><td>${(+detectionLimit || 0).toFixed(3)} mm</td></tr>
</table>

<div class="footer">
本报告由 MFL 智能检测可视化大屏自动生成 · Vue3 + ECharts · ${new Date().toLocaleString('zh-CN')}
</div>
</body>
</html>`

  downloadText(html, `MFL报告_${new Date().toISOString().slice(0,10)}.html`, 'text/html;charset=utf-8;')
}

/** 导出 Excel（CSV 格式，带 BOM，可被 Excel 正确打开） */
export function exportExcel(reportData) {
  const {
    timestamp, scanMode, peakVal, ppv, snr, fwhm, estDepth, estWidth,
    mean, std, uA, uB, uc, uExp,
  } = reportData
  const rows = [
    ['磁探伤检测报告', '', '', ''],
    ['生成时间', timestamp || new Date().toLocaleString('zh-CN'), '', ''],
    [''],
    ['参数名称', '数值', '单位', '备注'],
    ['最大峰值 |B|max', (+peakVal || 0).toFixed(3), 'mT', ''],
    ['峰峰值 P-P', (+ppv || 0).toFixed(3), 'mT', ''],
    ['信噪比 SNR', (+snr || 0).toFixed(1), 'dB', ''],
    ['半峰宽 FWHM', (+fwhm || 0).toFixed(2), 'mm', ''],
    ['估算裂纹深度', (+estDepth || 0).toFixed(3), 'mm', '标定曲线反演'],
    ['估算裂纹宽度', (+estWidth || 0).toFixed(2), 'mm', ''],
    [''],
    ['不确定度分析', '', '', ''],
    ['平均值', (+mean || 0).toFixed(4), 'mT', ''],
    ['标准偏差', (+std || 0).toFixed(4), 'mT', ''],
    ['A类不确定度 uA', (+uA || 0).toFixed(4), 'mT', ''],
    ['B类不确定度 uB', (+uB || 0).toFixed(4), 'mT', ''],
    ['合成不确定度 uc', (+uc || 0).toFixed(4), 'mT', ''],
    ['扩展不确定度 U(k=2)', (+uExp || 0).toFixed(4), 'mT', ''],
  ]
  const csvContent = '\uFEFF' + rows.map(r => r.join(',')).join('\n')
  downloadText(csvContent, `MFL_数据_${new Date().toISOString().slice(0,10)}.csv`, 'text/csv;charset=utf-8;')
}

/** 通用文本下载 */
function downloadText(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 从 ECharts 图表导出图片 */
export function exportChartImage(chartInstance, filename = 'chart.png') {
  if (!chartInstance) return
  const url = chartInstance.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#07111f' })
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
}
