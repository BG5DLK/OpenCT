# Open CT v1.1.0 验收报告

2026-12-06 执行。和 GitHub `24e444b` 中的 v1.0.0 对照。全部行为输入为自动化模拟。

| 项目 | 结果 |
|---|---|
| 基线 | v1.0.0 单元测试 8 项通过，历史模拟 CSV 独立复算 158 项。 |
| v1.1 单元 | Node.js 24.22.3 下 11 项通过。含终止行与提交分母分离、负窗 NCE、SDT 双尾修正、全选或全未选、空类、有效时长、重复顺序和质量状态。首次 SDT 极端夹具的预期值使用了错误常数，改用 Python 独立计算的数值后重跑通过。 |
| Chromium | 156.0.8078.79 下 9 项通过。完成默认 180 s、三行练习与重练、六项首页指标和六个折叠模块、中英文切换、触屏自定义、数据导出和中断回归。环境限制了 file:，使用同一 HTML 字节的离线请求拦截。 |
| Firefox | 144.0.2 下 9 项通过。直接打开离线 file:。在隔离配置目录运行。无头指针类型夹具和模拟时间戳的边界见上一版测试记录。 |
| 独立校验 | Python 3.12.14。从两个浏览器的各 13 行、52 条输入独立复算，各通过 193 项。采用原始项目、事件、配置和窗口重算，含 NormalDist、点击距离和区间、后续重复、干扰分母和 FNV 指纹。数值容限为绝对或相对 1e−8。历史样例同时通过 158 项。 |
| 交付 | 新旧 CSV 表头逐字节一致。两次构建 SHA-256 为 `e4502634d95b0970eab01c94a46817449b73aae2fc8162d07d9a15d8c3bdb6ef`。浏览器截图已刷新。Chromium PDF 为 2 页 A4，文本复核 NCE、d′、ICI 与科研用途声明。Runner、计时、正式流程及样式表与基线一致。 |

样例取 Chromium 默认协议真实导出，只把 `data_origin` 改为 `SIMULATED`。37 个正确、3 个错划，NCE 约 11.33 个／分钟。已提交行遗漏率 25.0%，错划率 3.125%，d′ 约 2.4566，ICI-CV 约 26.88%。这些是模拟计分结果，不能作为常模或临床参考。

## 复现

```bash
node build.mjs
node --test tests/core.test.mjs
CT_BROWSER_ARTIFACTS=/tmp/ct-test CHROMIUM_PATH=/usr/bin/chromium node tests/browser.cjs Chromium
CT_BROWSER_ARTIFACTS=/tmp/ct-test node tests/browser.cjs Firefox
python3 tests/reference.py /tmp/ct-test/formal-Chromium.csv /tmp/ct-test/formal-Firefox.csv examples/SIMULATED_CT.csv
```

浏览器测试需 Playwright。环境可设置 `PLAYWRIGHT_MODULE` 和 `PLAYWRIGHT_BROWSERS_PATH`。真实硬件、Safari、移动设备、屏幕阅读器人工验收、真人重测信度与临床验证尚未执行。新版主要指标的区间覆盖率、个体纵向解释与临床阈值尚待验证。

---

# Open CT v1.0.0 验收报告

执行日期为 2026-12-02。协议与数据验收使用合成输入。硬件计时及真人信效度研究未执行。

## 参考源码审计

以仓库 `main` 的 `e18d1d7b1b6122b3cb24443a0f528374cd2ca4e5` 为输入基准。实际源码与交付前复核的 SHA-256 如下。

| 文件 | 版本 | SHA-256 |
|---|---|---|
| SST_revised.html | 3.0.2-data | `2dbbc53865a0f9144684e0885da787e3774888e69c32681da1adec5effcda552` |
| CPT_revised.html | 2.6.10-data | `625135f1d240603a30f76cd7635d595fba09c5523f7889ceb1b612d5407a01a4` |

审计覆盖 SST 的头栏、页宽、按钮、指标卡片、A4 打印，及 CPT 共享规范的主题 tokens、语言选择、逐试次与事件导出。CT 采用共用色值、字体栈、30 px 左侧标志、820／960 px 页宽、9 px 按钮及单语言切换。应用整体语言选择从 SST 报告的单语言交互延伸到设置和指导。按划消任务需要采用浅色固定行，沿用原始与派生数据分开的记录方式。程序运行、计时与得分逻辑为 CT 独立模块。

## 范围与追踪

| 需求 | 证据或约定 | 实现 | 验收 |
|---|---|---|---|
| 默认 180 s、练习 3 行、12 项／4 目标，干扰 3／3／2 | 项目原创协议 | protocol、runner | 默认配置、轮换、固定种子及连续超时 |
| 单行固定布局、正确与错误同样标记 | 项目工程约定 | styles、app、runner | 实际行宽、鼠标/触屏、点位、扩大/裁剪视口 |
| 单调时钟、截止边界与中断 | 软件测时，处理与事件双时钟 | timing、runner | 精确边界单元测试，另验证浏览器隐藏、失焦、全屏退出事件及缩放 |
| 已提交分母、终止行、空行及重复 | 计分契约 | runner、scoring | 金样本、零分母、独立 CSV 复算 |
| 序列、间隔、窗口、位置和描述性区间 | Type 7 与项目定义 | scoring、quality | 独立统计、窗口界点、串行、行块可重复性 |
| 单文件、语言、模拟 CSV 与截图、打印 | 现有任务共享界面规范 | export、app、report、build | file:// 离线、浏览器下载、两张实际截图、A4 PDF |
| 可访问性与安全 | 研究设备条件及标准 DOM | app、styles、export | 键盘表单/提交控制、语义标签、纯文本输出、公式起始字符转义、无外部请求 |

## 实际命令与输出

先创建金样本测试并运行，得到预期的模块尚未实现错误。然后实现纯函数和运行模块，复跑原测试，并添加行块区间及坐标映射回归。

```bash
cd chatgpt1202/Open_CT
node build.mjs
node --test tests/core.test.mjs
python3 tests/reference.py examples/SIMULATED_CT.csv
CHROMIUM_PATH=/usr/bin/chromium CT_BROWSER_ARTIFACTS=/tmp/open-ct-artifacts node tests/browser.cjs Chromium
node tests/browser.cjs Firefox
pdfinfo /tmp/open-ct-artifacts/report.pdf
```

浏览器脚本用 Playwright。当前执行环境用 `PLAYWRIGHT_MODULE=/opt/codex/cua_node/lib/node_modules/playwright`，Firefox 浏览器文件通过 `PLAYWRIGHT_BROWSERS_PATH=/workspace/work/browsers` 定位。Docker/沙箱内的 Firefox 以受授权的本地浏览器方式运行。应用和核心测试无需 Playwright。

| 执行 | 实际结果 |
|---|---|
| Node.js 24.22.3 | 8 项通过，0 项失败。单文件连续构建的 SHA-256 一致。 |
| Chromium 156.0.8078.79 | 9 项通过。含默认完整 180 s 虚拟钟流程、键盘下一行与真实浏览器鼠标/触屏注入、狭窄视口、缩放、四类中断及 XSS 回归。 |
| Firefox 144.0.2 | 9 项通过。直接离线加载；在 Gecko 无头驱动缺失 pointerType 的情况下测试夹具为已知输入补齐该属性。 |
| Python 3.12.14 | 对浏览器模拟导出的 13 行、52 个输入，完成 158 项独立复算。连续数值容差为相对或绝对 1e−8。 |
| 截图与打印 | 两张 1120 × 720 的实际 Chromium 截图。打印结果为 2 页 A4，文本抽取确认报告、已展开逐行表及科研用途声明。 |
| 参考文件 | Git 差异为空，SST/CPT 的 SHA-256 与输入基准一致。 |

合成样例的正式阶段为 180 s，含 12 行已提交与 1 行超时未提交。全程 37 次正确划消、3 次错划，已提交行遗漏率为 25.0%。

## 审阅与限制

- 状态机检查包括重复开始、计划行尚未呈现即停止、超时对话框、记录行和项目唯一性及旧阶段的清理。浏览器时钟仿真将测试事件时间与受控时间轴对齐，并在纯函数测试中独立变化事件与处理时刻。
- Chromium 的 file:// 受当前机器管理策略阻止，使用同一 HTML 字节的离线请求拦截。Firefox 用 file:// 直接打开。页面启动与施测测试监控了外部 HTTP 请求和页面脚本异常。
- 浏览器事件分支通过注入的可见性、失焦与全屏事件验证。Chromium 通过 DevTools 仿真可视缩放，Firefox 注入 DPR 变化测试同一保护逻辑。桌面及触屏为浏览器软仿真。Gecko 驱动产生空指针类型的首次运行曾失败，补充测试夹具后重跑通过。运行应用时，未知类型按不支持的指针记录。真实设备、实际后台延迟与注视路径需另行实测。
- 已检查单文件生成、无运行依赖、动态文字经 textContent、输入的 CSV 转义和报告文本回归，以及鼠标/触屏命中分类。屏幕阅读器人工验收与实际无障碍施测 NOT RUN。目标选择以鼠标/触屏为协议，键盘可操作设置、语言、下一行和结束控件。Safari 与真实移动设备 NOT RUN。
- `SIMULATED_CT.csv` 由已运行浏览器的默认协议导出，只重写 `data_origin` 为 SIMULATED。源码、独立 Python 和两个 PNG 随项目交付。真实未成年人样本、信度、常模、早期研究与临床效度 NOT RUN，见 [METHODS.md](METHODS.md)。


## 独立仓库复跑 · 2026-12-06

Open CT 迁入独立仓库后重新运行构建、11 项单元测试及 Chromium、Firefox 各 9 项浏览器测试。用原模拟样例和两份新浏览器导出独立复算，各通过 193 项。构建出的 HTML 与迁移来源逐字节一致。打印输出仍为 2 页 A4。
