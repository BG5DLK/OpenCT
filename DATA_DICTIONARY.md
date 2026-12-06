# Open CT CSV 数据字典

`ct-1.0.0` 使用 UTF-8 BOM、逗号分隔和 CRLF。引号按 CSV 规则加倍。空字段代表缺失或该列不适用。正式和练习分别导出。一个文件为一个正式会话或一次练习尝试。连续会话以 `session_id` 关联；`phase + trial_id` 分开正式与练习。各自拥有固定行、项目及输入 ID。

## 主体记录

| record_type | 含义与关键字段 |
|---|---|
| metadata | `parameter,value` 为来源、ISO UTC 开始时间、时区、`performance.timeOrigin`、浏览器 UA、操作系统提示、屏幕 CSS 尺寸、长任务接口支持与实际有效指针类型。例数据的 `data_origin` 为 SIMULATED。 |
| config | 实际参数、主种子、阶段种子、练习尝试号、PRNG 版本、截止口径、布局名义参数。 |
| trial | 每文件一条阶段总记录。状态为 finished 或 aborted，原因和开始时钟、结束时钟、截止及回调处理时间保留。 |
| row | 每行一条。行序号从 1 开始。状态为 planned、presented、submitted、timed_out、interrupted。导出用结束快照，planned 行尚未呈现。包含软件呈现、关闭或提交时刻，实际行框、可视区与 DPR。 |
| item | 每项目一条。项目序号从左向右 1 开始。代码为 3-above、3-below、8-above、8-below；`is_target` 为 1／0。包括项目实际命中矩形。标记状态可由原始输入重建。 |
| input_event | 一条操作记录，`input_kind` 为 pointer 或 submit。后者包括键盘操作。带 `event_id,row_id,item_id`、分类、指针类型、主指针标记、按钮、坐标及三种时间。 |
| raf_frame | rAF 回调时间戳与相邻帧间隔，关联当时的呈现行；1 帧时无间隔值。 |
| long_task | 性能观察器报告的主线程任务开始时间与时长，记录起点所在行（如果有）。支持状态见 metadata。 |
| quality | 阶段或行的复核事件。包含原因及适用的主钟时间、可视区、DPR 或缩放。 |
| metric | 数值、单位、N、分母、结果范围、状态、原因、计分版本和适用的区间参数。 |

`participant_id` 为匿名研究编号。文件名中编号字符可被清理，CSV 内保留输入值。文本前导单引号、制表符、换行，或首个非空白字符为 `= + - @` 的文本，额外加一个前导单引号防止表格公式执行。程序化读入文本字段时，若有前导单引号只移除一个即可恢复原值。真正的数值类型保留负号。

## 计时、布局和输入

- 带 `_perf_ms` 的时间字段使用同一浏览器单调钟，单位为 ms。 `raw_event_timestamp_ms` 可能是纪元时钟或浏览器相对坐标。 `event_time_perf_ms` 是归一化后的事件时刻，`handled_perf_ms` 是操作处理时间。记录的呈现时刻来自软件命令。
- `stim_x_px,stim_y_px,stim_width_px,stim_height_px` 是相对于视口的 CSS 矩形， `client_x_px,client_y_px` 是点击位置。 `viewport_*_px` 和 `visual_scale` 报告可视区及缩放。
- `input_event.outcome` 可为 correct、incorrect、duplicate、blank、submitted、late、stale_row、stale_time、stale_item、outside_item、non_primary、unsupported_pointer。唯有 correct／incorrect 为唯一作答；submitted 关闭该行并赋予完整行分母。
- `state,reason` 以相应记录类型区分。结束原因为 deadline、practice_complete、user、visibility、blur、fullscreen_exit 或 viewport_invalid。每个停止发生一次，不重开已终止阶段。

## 统计字段

| 字段 | 定义 |
|---|---|
| metric_id | 稳定英文标识。 `correct_n, false_n, net_score, correct_per_min` 为全程成绩；`submitted_*` 使用已提交行；`terminal_*` 使用终止未提交行。 |
| scope, scope_id | overall、window_30s、half、position、distractor、distance_band。窗及位置序号从 1 起；干扰按刺激 code，距离按索引差 1、2、3+。 |
| estimate, unit | 未舍入值。比例为 0–1；时刻和间隔为 ms，计数或速度见 unit。 |
| n, denominator | N 为计入统计的样本数，分母仅在比例或速率等适用项目给出。每分钟速率和提交吞吐量的时间分母以 ms 表示。 |
| window_start_ms, window_end_ms | 相对第一行呈现的时间窗边界。 |
| status, reason, algorithm_version | valid、caution、not_applicable、invalid，原因码，计分版本。invalid 可保留审计值，正式解释需检查 status。 |
| ci_low, ci_high, ci_method, ci_n, ci_block_rows, ci_replicates | 描述区间端点、方法、纳入行数、块长与复制次数。其余情况为空。 |

指标的时间和入排口径见 [METHODS.md](METHODS.md)。独立 Python 脚本读取 row/item/input_event 后重新计算，metric 记录只用于对照。


## v1.1.0 兼容扩展

- 原始列名、顺序、记录类型与 schema `ct-1.0.0` 保留。新统计以 `algorithm_version=ct-1.1.0` 识别。本版独立脚本可复算此前 v1.0.0 的导出。
- `metadata` 增加 `scoring_version`、`protocol_fingerprint`、`clinical_validation`、`doi_status`。指纹为 UTF-8 JSON 数组的 FNV-1a 64 位十六进制，数组顺序为协议 ID、协议版本、随机化版本、时长、练习行数、每行项目数、每行目标数、命中区宽、项目间距、行顶部；种子、设备和软件版本不参加。
- `quality` 用 `parameter,value` 存 `technical_status`、`comparison_context`、`statistical_flags` 和 `administration_conditions`。旧 `reason` 行继续保留。指标可用性读 metric 的 status；指标性质读 `parameter=metric_nature` 的 value。
- `net_per_min` 支持全程、固定 30 秒窗、半程。分母是实际毫秒；N 为有效标记数。部分会话 `comparison_context=partial_session`。其他施测条件独立标志。
- `submitted_d_prime`、`submitted_criterion_c` 用已提交项目。全选或全未选标为 `constant_mark_pattern`，计算值仅供审计。三个 `distractor_*` 指标用本类别已提交项目数和唯一错划数。
- `mark_distance_median_px`、`mark_speed_median_px_s` 使用 CSS 像素及 CSS 像素／秒。重复率分母为有效同一行项目尝试数，未归类记录可单独检查。累计曲线可由 input_event 的已接受时间与正误重建。
