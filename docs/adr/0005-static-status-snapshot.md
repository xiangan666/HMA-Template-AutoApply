# 0005 状态以静态 `status.js` 为主、桥接为辅

- 状态：已采纳
- 日期：2026-11-29

## 背景

WebUI 需要展示状态、模板列表与日志。最初完全依赖 KernelSU 注入的 `ksu.exec`：

- v1.0.2 用 `ksu.exec(cmd, cb)`，无回调；
- v1.0.3 探测四种签名并等待桥接注入，仍全部失败；
- 设备实测 `ksu` 对象字段为 `enableEdgeToEdge, exec, exit, fullScreen, getPackagesInfo, listPackages, moduleInfo, spawn, toast`，`exec` 存在但不回调，`spawn` 可用。

结果是页面打开后状态、模板下拉、日志全空，用户以为模块坏了。

## 决策

1. 守护进程每轮同步后执行 `write_status_js()`，把单行 JSON 写成 `window.HMA_STATUS={...}` 存到 `webroot/status.js`；
2. 页面加载时先 `<script src="status.js">`，直接渲染静态快照，`loadStatic()` 在桥接失效时仍能显示；
3. 桥接可用时再执行 `status --json` 与 `log 60` 做实时覆盖；
4. 按钮操作按 A（`exec` 三参）→ B（两参）→ C（Promise）→ D（同步返回）→ E（`spawn` + `sh -c`）依次尝试，成功后记忆签名；
5. 「接口自检」输出 `ksu` 字段与五种签名的实际结果，便于定位管理器差异。

## 后果

收益：

- 打不开桥接的设备也能看到完整状态，模块可用性可感知；
- 页面不再依赖单一未文档化的 API；
- 自检输出可直接作为问题报告素材。

代价：

- 状态最多滞后一个轮询周期（默认 8 秒），`start`/`stop` 会立即刷新；
- `status.js` 是模块目录内的生成文件，重装模块会被覆盖，需要守护重新写入；
- 页面存在两套数据路径，排查时需先确认当前用的是哪一套（页面底部显示数据来源）。

## 替代方案

| 方案 | 未采用原因 |
| --- | --- |
| 只用 `ksu.spawn` | 该版本可用，但不同管理器版本字段不一致，单路径风险高 |
| 页面通过 `fetch()` 读本地文件 | WebView 的 `file://` 跨源限制，不可靠 |
| 内置 HTTP 服务 | 需要常驻端口与权限，攻击面与功耗都不合适 |