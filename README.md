# 论文精读笔记本 · Notebook

[下载单文件 HTML](https://github.com/Alan200107/paper-reading_zh/raw/refs/heads/main/index.html) · [下载完整项目 ZIP](https://github.com/Alan200107/paper-reading_zh/archive/refs/heads/main.zip) · [使用说明](使用说明.md)

在 Mac 上读论文、整理文章、回看对话，把选中的导读、思维导图和复习题写进自己的 Obsidian 知识库。前端是一个包含样式和依赖的 HTML 文件，本机 Python 服务负责模型调用、公开网址导入和经确认的文件写入。无需 Google 订阅。

## 选一种打开方式

| 功能 | 双击 index.html | 启动本机服务 |
| --- | --- | --- |
| 导入本地 PDF、Word、文本和 Markdown | 支持 | 支持 |
| 阅读、编辑笔记、自测、备份 | 支持 | 支持 |
| 生成导读、关键词、思维导图、闪卡、报告 | 手动复制到 ChatGPT，粘回回答 | 可按篇自动生成 |
| Codex 订阅、其他 API、Ollama、网页导入 | 需要本机服务 | 支持 |
| Obsidian | 下载 Markdown 或用应用链接 | 选择库、预览、确认写入 |

**只想使用一个文件**，下载上方的 HTML，用浏览器打开即可。单文件包含解析、公式排版和界面依赖，无需 npm、Python 或在线 CDN。浏览器离线时可阅读与复习，在线模型调用仍需要网络。

## 直接修改 HTML

用 VS Code 等文本编辑器打开 [index.html](index.html)。在文件开头搜索 **自定义设置**，可以改应用名称、初始笔记本名、主题色、自动精读默认值和精读偏好。保存为 UTF-8，刷新浏览器即可看到变化。已有笔记本保留自己的名称和设置。

- 搜索 `界面结构` 修改页面布局，搜索 `src/style.css` 修改样式。
- 搜索 `src/reading.js` 修改精读提示词，搜索 `src/studio.js` 修改工作室工具，搜索 `src/compose.js` 修改 Obsidian 汇总方式。
- 文件末尾是内嵌依赖与第三方许可，通常不需要编辑。请勿将密钥、登录信息或个人材料写入要分享的 HTML。

## 完整版快速开始

1. 解压到独立文件夹，使用 Python 3.9 或更新版本和近期版本的 Chrome 或 Safari。Python 服务只依赖标准库。
2. 双击 **启动笔记本.command**。也可以在该目录执行 `python3 -I -B server.py`，打开 [本机笔记本](http://127.0.0.1:52649/)。保持终端运行，用 Control + C 关闭服务。
3. 点击右上角的模型名称。默认方式需要本机安装 [Codex CLI](https://developers.openai.com/codex/cli/) 并选择 [ChatGPT 登录](https://developers.openai.com/codex/auth/)。也可以直接选择下面任一可用服务。
4. 用「添加来源」导入文件、公开 HTTPS 地址或正文。**自动精读默认开启**，每份新资料会立即向选中的模型发送一次请求。可在导入前关闭。没有模型时仍能先保存资料。
5. 阅读中心概览，在工作室打开三遍精读、自测和导图。完成后点击 **Obsidian**，核对勾选内容、知识库和路径，预览后确认写入。详细操作见 [使用说明](使用说明.md)。

直接打开 `index.html` 也可阅读、解析文件、练习、备份和下载。此时提供手动复制到 ChatGPT 网页再粘回的流程，Obsidian 使用剪贴板和应用链接。直接打开 HTML 的浏览器数据与本机服务分开。

## 模型与费用

| 方式 | 使用条件 | 模型选择 |
| --- | --- | --- |
| 本机 Codex | ChatGPT 账号的可用 Codex 用量 | 默认、CLI 内置列表或模型 ID |
| OpenAI API | `OPENAI_API_KEY` | 支持 Responses 的文本模型 |
| Claude API | `ANTHROPIC_API_KEY` | 支持 Messages 的文本模型 |
| DeepSeek API | `DEEPSEEK_API_KEY` | 支持 Chat Completions 的文本模型 |
| Gemini API | `GEMINI_API_KEY` | 支持 OpenAI 兼容接口的文本模型 |
| Ollama | 本机 `127.0.0.1:11434` 服务 | 已安装并可用于对话的模型 |
| 自定义兼容服务 | `NOTEBOOK_API_BASE` 和专用 `NOTEBOOK_API_KEY` | 支持 Chat Completions 的文本模型 |
| ChatGPT 网页 | 自行在网页发送并粘回回答 | 由网页选择 |

- 点击「获取列表」或填写模型 ID。服务列出的模型未必支持文本对话和结构化输出。Codex 列表由 `codex debug models --bundled` 提供，账号实际访问权限可能不同。精读需要模型按提示返回完整的 JSON。
- 可在设置中临时输入密钥，或在启动 Python 的终端设置表中的环境变量。输入框里的密钥仅在当前标签页内存中使用，刷新后清除。标签页用 sessionStorage 记住供应商和模型 ID。不要把密钥填进模型名称、网址、资料正文或代码。没有自动读取 .env 的机制。
- 使用自定义服务时，将 `NOTEBOOK_API_BASE` 设为可信的 HTTPS 根地址，例如 `https://api.example.org/v1`，使用标准 443 端口，不含查询参数和密钥。重启 Python 服务后会出现「自定义兼容 API」。程序分别拼接 `/models` 和 `/chat/completions`，且不跟随模型接口的重定向。获取列表失败时可以手动输入 ID。
- [ChatGPT 与 API 的计费相互独立](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)。选择 API 会使用相应服务商的账户额度或余额。其他服务的网页会员不会在这里自动获得 API 访问权限。Codex 模式检查 ChatGPT 登录，账号开启的额外用量设置仍适用。不会买入额度、自动重试或在失败后换用其他模型。
- [Codex Cloud](https://developers.openai.com/codex/cloud/) 面向云端任务与项目环境，本项目仅接入本机 Codex CLI。没有视频生成、云端同步或其他服务的会员代登录。

## 数据边界

使用环境以个人 Mac 为主。服务固定监听 `127.0.0.1:52649`，检查 Host、Origin 和本机请求令牌。请勿转发端口、作为共享服务运行或将服务放到公网。使用专用本机账号和可信浏览器。来源和笔记保存在当前浏览器的 IndexedDB，不同浏览器或不同用户配置互不共享。请定期导出 JSON 备份。备份可能包含私人原文和聊天。

在线生成会向用户选定的模型发送相关内容。导入 URL 会由本机访问相应公网地址。Codex 在空临时目录中使用临时会话和限制工具的配置。API 请求由本机服务转发。导出预览会在本机读取已登记库的 Markdown 文件开头以检查来源和同名冲突。应用不会把库里的文件发送给模型。只处理有权使用的资料，保密材料请先关闭自动精读并评估所用服务。

## 源码修改与验证

如果更喜欢分文件开发，在 `src/` 下编辑，再执行 `python3 -B build.py` 更新 HTML。构建器会检查单文件有没有被直接修改过。若你已手改 HTML，请先保留修改或将改动移入对应的源码。仅在确定以源码替换单文件时才运行 `python3 -B build.py --force`。

在源码目录运行以下命令。测试使用合成材料、临时库和模拟服务，不需要凭据。Node 测试建议 Node 22 或更高版本。

```sh
python3 -B build.py --check
python3 -B -m unittest discover -s tests -q
node --test tests/reading.cjs tests/study.cjs tests/compose.cjs tests/workflow.cjs tests/source-tools.cjs tests/layout.cjs tests/modal.cjs
```

- 构建器从 `src/` 与 `vendor/` 生成单文件网页。可选的 `tests/import-files.cjs` 需要另备 Playwright 和 Chrome。第三方软件的许可文本包含在 `vendor/*.LICENSE` 和生成的 HTML 内。
- GitHub 上直接托管 HTML 只能使用手动模式。完整功能需要每位用户在自己的设备上启动服务、选择自己的账号或 API，并使用自己的知识库。
