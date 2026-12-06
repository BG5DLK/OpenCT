# Open CT

Open CT 是一个单文件数字划消任务。每次呈现一行数字，参与者找出上方有短线的数字 3，划消后自行提交这一行。它既记录最后做对了多少，也记录每次划消的位置和时刻。

## 运行

下载并打开 [Open_CT.html](Open_CT.html)（v1.1.0）。默认先练习 3 行，正式任务为 180 秒，每行 12 项，其中 4 项是目标。建议用桌面鼠标完成默认协议。触屏、自定义参数和部分会话会在报告里标记。

结束后可导出 CSV 或打印。报告以每分钟净划消数为主要指标，另列遗漏、错划和划消间隔。三类干扰项各有自己的分母。d′ 使用已提交行，作为探索性结果阅读。

## 开发与复核

```bash
node build.mjs
node --test tests/core.test.mjs
python3 tests/reference.py examples/SIMULATED_CT.csv
```

[方法](METHODS.md) · [数据字典](DATA_DICTIONARY.md) · [验证与浏览器测试](TEST_REPORT.md) · [模拟报告](screenshots/report-simulated.png) · [仓库许可证](LICENSE)

样例为模拟数据。软件供科研使用，尚无临床验证。项目 DOI 尚未确认。

*AI 使用披露：本次仓库迁移、构建与测试核对和说明文字有 ChatGPT（Codex）协助。*
