# 声笺 VoicePocket

**把录音变成可以搜索的笔记。**  
A private, browser-based audio notebook for meetings, lectures and interviews.

[打开网页版 / Try it now](https://lululu123890.github.io/voicepocket/) · 免费、无需账号、无需上传录音。

![合成会议录音工作台预览](assets/voicepocket-preview.png)

## 用它做什么？

1. **导入录音**：选择本地文件或体验合成会议示例。
2. **检查音质**：看看声音是否偏小、是否疑似爆音或有太多安静片段；原声与清晰试听（高通与有限增益）可切换，还能模拟嘈杂环境试听。
3. **自动转写**：点击后下载免费开源的多语言 Whisper 多语言量化模型（默认均衡 Base 约 77 MB，快速 Tiny 约 41 MB、细致 Small 约 249 MB；另有运行时文件），通过 CPU/WASM 或 WebGPU 在浏览器运行。支持中文、英文或自动识别。不同试听版本转写分别保存，可以对照与修正。
4. **查找内容**：支持简繁中文的关键词定位到转写片段，点击时间回听，标记重点并编辑文字、添加自己的感悟。
5. **导出**：生成 TXT、SRT 字幕、重点笔记、带时间戳 JSON 或当前试听的 WAV。

默认有一个约 30 秒的虚构会议示例，中文合成语音与原始文案已配好时间范围，可以马上体验播放器、搜索「周五」、标记和导出，即便未下载 ASR 模型。示例字幕是手工标注，不冒充 AI 转写结果。

## 隐私和使用限制

- 录音、字幕与个人笔记都在浏览器内处理，不上传到服务器，不使用账号或付费 API。首次主动点击转写时才会向固定的 Transformers.js CDN / Hugging Face 模型仓库下载公开模型；浏览器可缓存文件。
- 单个文件建议 20 分钟、80 MB 以下；浏览器支持的音频格式取决于设备，录音越长、CPU 越慢，需要等待越久。刷新/离开页面前导出笔记，工作区不自动长期保存个人录音。
- 质量检查基于浏览器解码的音频，音量/削波/安静比例为近似提示，不是识别准确率或真实 SNR 测量。清晰试听是高通滤波加有限增益，不是神经网络降噪；模拟嘈杂是在副本中添加可复现的人工噪声。原文件不会改写。
- 不同大小的 Whisper 模型均可能识别错字、专有名词、多人重叠和嘈杂语音；提供手工编辑和回听。时间戳来自模型或导入字幕，缺失时间戳会标明整段/不精确。
- 导入 SRT 或本工具导出的 JSON 不需要模型。导出的 WAV 为内部 16k 单声道试听版本（非原始文件）。

## 本地运行

核心前端没有 npm 运行时依赖。clone 后运行 Python 静态服务，然后访问 http://localhost:8000：

~~~bash
python -m http.server 8000 --directory docs
~~~

Node.js 22+ 可以运行离线测试：

~~~bash
node --test tests/*.test.mjs
~~~

## 项目技术与来源

本项目把之前三项语音工具的核心思想做成用户友好的 Web 工作台（浏览器 JavaScript 实现，不依赖三个 Python 包）：

- [SpeechData Guard](https://github.com/lululu123890/speechdata-guard)：解码后录音音量、疑似削波、安静片段检查，以及重复文件确认。
- [SpeechRobust Bench](https://github.com/lululu123890/speechrobust-bench)：保留原音的确定性噪声试听、不同试听版本分别转写。
- [AudioSeek RAG](https://github.com/lululu123890/audioseek-rag)：时间戳、关键词定位、从原录音回听与笔记导出（不假装是生成式问答）。

模型：[Whisper Tiny](https://huggingface.co/onnx-community/whisper-tiny)、[Base](https://huggingface.co/onnx-community/whisper-base)、[Small](https://huggingface.co/onnx-community/whisper-small)（OpenAI Whisper 多语言模型的 ONNX 版本）；固定 revision 和 Transformers.js 3.8.1；CPU/WASM 或 WebGPU。模型、运行时及其资产适用各自上游许可。示例使用原始虚构中文文本和 Windows 中文合成语音，不包含私有研究数据或真实会议录音。

2026-12-31：公开网页实际完成 Tiny 与 Base 模型 CPU/WASM 中文会议示例转写，两者均返回 4 个带时间戳片段，Base 在该例中保留了周五时间与完整末句，但仍有错字。Small 和 WebGPU 未实测；示例字幕可用于回听核对，不把单例当作准确率基准。中文模式将结果显示为简体（JSON 保留发生转换的原始文字）；搜索兼容繁简输入。繁简转换使用随项目分发的 OpenCC JS 1.4.2 t2cn 浏览器模块，许可见 docs/vendor/opencc-js。

AI-assisted project. MIT license for project code.
