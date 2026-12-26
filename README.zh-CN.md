<div align="center">

<a href="https://vedariy.github.io/mindmapix/">
  <img src="./docs/assets/hero-banner.svg" alt="mindmapix — 本地优先的有机思维导图编辑器" width="100%" />
</a>

<br />
<br />

[![CI & GitHub Pages](https://github.com/Vedariy/mindmapix/actions/workflows/ci-and-pages.yml/badge.svg)](https://github.com/Vedariy/mindmapix/actions/workflows/ci-and-pages.yml)
[![npm version](https://img.shields.io/npm/v/mindmapix?color=cb3837)](https://www.npmjs.com/package/mindmapix)
[![License: MIT + Apache-2.0](https://img.shields.io/badge/License-MIT%20%2B%20Apache--2.0-0284c7.svg)](./LICENSE)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5.7-3178c6.svg)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-149eca.svg)](https://react.dev/)
[![Local-First](https://img.shields.io/badge/Architecture-Local--First%20%2B%20E2EE%20P2P-10b981.svg)](./docs/p2p-webrtc-collaboration-spec.md)

<h3>
  <a href="https://vedariy.github.io/mindmapix/">🚀 打开在线应用</a>
  &nbsp;·&nbsp;
  <a href="./docs/user-guide.en.md">📖 使用指南 (EN)</a>
  &nbsp;·&nbsp;
  <a href="#为什么选择-mindmapix">✨ 核心功能</a>
  &nbsp;·&nbsp;
  <a href="#快速开始">⚡ 快速开始</a>
  &nbsp;·&nbsp;
  <a href="#整洁架构与模块化插件">🧩 插件系统</a>
</h3>

<p>
  <a href="./README.md">🇬🇧 English</a>
  &nbsp;·&nbsp;
  <a href="./README.ru.md">🇷🇺 Русский</a>
  &nbsp;·&nbsp;
  <strong>🇨🇳 简体中文</strong>
  &nbsp;·&nbsp;
  <a href="./README.sw.md">🌍 Kiswahili</a>
</p>

<p>
  从一个问题开始，理清想法，随时接着上次继续思考。MindMapix 无需注册账号，所有导图默认保存在本地浏览器中。你可以随时导出独立文件，或邀请他人实时协作。
</p>

</div>

---

## 五分钟上手 MindMapix

1. **从一个问题开始。** 在首页输入“我的花园可以一个月不浇水吗？”，按 **Enter** 创建导图，再添加两个分支：“已知信息”和“需要验证”。也可以直接打开[花园示例导图](./docs/examples/garden.omx)。如果想把想法先保存为笔记并停留在首页，请点击 **存为笔记** 或按 **Alt+Enter**（Mac 为 Option+Enter）。
2. **把问题变成行动清单。** 选中任意分支并打开 **工具**（Mac 为 `⌥⇧W`，Windows / Linux 为 `Alt+Shift+W`），添加清单或草图。更多练习和本地 MCP 配置说明见[工作工具指南](./docs/work-tools.md)。
3. **随时无缝衔接。** 在 **我的导图** 中查看每张导图的保存状态。隐藏的星标导图仍保存在本地库中。清理浏览器站点数据前，建议先将仅保存在浏览器中的导图导出到磁盘。

### 整理磁盘中的导图归档

打开 **我的导图 → 在磁盘中查找导图** 并选择一个文件夹。同一文件夹中的文件会自动聚合成星群，节点越多的导图星体越大。点击任意一颗星即可高亮其所在文件夹轮廓，并连线显示内容完全相同的副本。

如需扫描整个主目录或磁盘分区，请在本地运行 [MindMapix CLI](#快速开始)。扫描完成或手动停止后，可按路径选择具体文件：

| 操作 | 效果 |
| :--- | :--- |
| 星标（设为主文件） | 将某一份副本标为主文件并显示金色光晕，可随时更改。 |
| 链接 | 设定主文件后可在其他副本上使用：将重复副本移入系统回收站，并在原位置创建符号链接，编辑链接会直接同步到主文件。 |
| 回收站 | 将重复副本移入系统回收站；若是唯一文件则保留在磁盘上，仅从后续扫描结果中隐藏，可随时在应用回收站列表中恢复。 |

执行磁盘操作前请先核对确认弹窗中的两个路径。MindMapix 会阻止删除或替换已被直接符号链接指向的文件，已创建的链接路径记录在本地 `~/.mindmapix/links-v1` 中。更换主文件不会重定向已有链接，在应用外重命名文件可能会使链接失效。浏览器原生文件夹选择器仅支持只读扫描。

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/preview-organic-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/preview-organic-light.svg" />
    <img src="./docs/assets/preview-organic-light.svg" alt="mindmapix 有机思维导图预览" width="96%" />
  </picture>
  <br />
  <sub><em>由 <code>mindmapix</code> 原生贝塞尔曲线 SVG 引擎直接渲染，自动适配 GitHub 浅色 / 深色主题。</em></sub>
</div>

---

## 为什么选择 `mindmapix`？

| 能力 | 开箱即得 |
| :--- | :--- |
| **🌿 真正的有机放射图形** | 渐细三次贝塞尔曲线分支（可调弯曲陡度）、沿分支上缘流动的文字、**上下文自适应节点控制盘**（受保护的核心 5 球 + 插件槽位与可换皮肤）、9 种方框形状、6 种中心主题形状、云朵边界与互不遮挡的分支徽章。 |
| **🧭 2D 分支树冠旋转 (`↺`)** | 将任意展开分支的整棵子树在 2D 平面自由旋转（向上、向下、斜向或任意角度），配备实时**量角器罗盘 HUD**（`Shift` 15° 吸附、`Alt` 自由旋转、点击 `+45°`、`Alt+点击` 重置），`Tab`、`Enter` 与自动排版都会沿新方向自然生长。 |
| **🌳 节点折叠与 `Alt+拖拽` 重新挂载** | 画布分支路口一键折叠（`−` / `+N`，`Alt+点击` 递归折叠整棵子树）、按层级折叠（`Alt+1..4`，`Alt+0` 全部展开），按住 **`Alt+拖拽`** 即可将子树改挂到新父节点，或将叶节点拖到空白处转为自由便签。 |
| **🗒️ 自由便签与有机聚落** | 在画布任意位置放置自由便签——相邻便签会自动聚合成带标题的有机聚落轮廓并锚定到最近分支，支持 `Shift+拖拽` 克隆，并可一步拖入节点转化为正式分支。 |
| **📦 通用旧归档救援** | 100% 本地浏览器解析 **`.imx`** (v7 / v10 / v11)、**MindManager (`.mmap`)**、**ThinkIt / MyThoughts (`.mytx`)**、**`.omx`** 与整库备份 **`.mindmapix.zip`**，完整保留多中心导图、笔记、链接、任务、连线与嵌入图片。 |
| **🧠 4 种同步思维视图** | 在同一份图谱上瞬时切换 **自然（Organic）**、**胶囊（Speed Map）**、**360° 放射（Radial）** 与 **思绪流（Fast Capture 气泡流）**。 |
| **🏠 首页、工作空间与笔记** | 首页按 `Enter` 创建导图、`Alt+Enter` 存为笔记、`Shift+Enter` 换行；在 **我的导图** 中连接星标、浏览导图库并导出包含回收站笔记的完整备份；私密记录使用独立加密归档。 |
| **📄 分屏实时预览** | 点击任意 `📎` 附件（`.md`、`.mmd`、`.docx`/`.docs`、`.txt`、`.pdf`）、节点 Markdown 笔记、网页资源或 YouTube 链接（`youtube-nocookie`）即可分屏查看——**左侧导图、右侧阅读/预览**（可拖拽分割线）。 |
| **📊 Mermaid 图表与 🌀 传送门面板** | 直接在节点内或通过实时 Mermaid Studio 编写并渲染 **Mermaid 图表**；将中心主题拖到其他节点即可嵌套为关联子导图，并通过 **Portal Deck** 或分屏在星图之间快速跳转。 |
| **🗺️ 画布小地图与柔焦缩放光学** | 使用交互式 **画布小地图**（`Shift+M`）、**柔焦缩放光学**、自适应缩放布局与 SVG 几何缓存，在大型导图上流畅平移和缩放。 |
| **🔒 加密 `.omx` 保险箱（纯内存模式）** | 使用 **AES-256-GCM + PBKDF2（600,000 次迭代）** 整包加密 `.omx`（结构、笔记与二进制附件），并支持多域名 **Passkey（`ES256 + PRF`：Touch ID / YubiKey）**。解锁后的保险箱严格运行在内存中，不写入 IndexedDB、快照、AI 或 P2P。 |
| **🌍 多语言界面（`RU` · `EN` · `简体中文` · `Kiswahili`）** | 在首页、星图、导图库、编辑器与设置中即时切换界面语言，采用按语言懒加载分包并预缓存至 PWA，完全支持离线切换。 |
| **🔐 端到端加密 P2P 实时协作** | 基于 WebRTC + Yjs，支持实时光标、按成员隔离的撤销/重做、视角跟随与 32 KB 分片附件传输。 |
| **🔢 高效编辑体验** | 空白处自由拖拽平移、三指/中键/`Space+拖拽` 平移、`Shift+拖拽` 或 `V` 框选、光标锚定缩放、智能 `Cmd/Ctrl+V` 粘贴、`1. 2. 3.` 自动编号、`Alt+H` 历史时间线、`Alt+L` 锁定节点、`F5` 演示模式与 **黑曜丝绒** 深色主题。 |

<details>
<summary><strong>🗺️ 查看多中心导图展示（同一画布多个中心主题）</strong></summary>
<br />
<div align="center">
  <img src="./docs/assets/preview-multimap.svg" alt="mindmapix 多中心导图预览" width="94%" />
</div>
</details>

---

## 横向对比

| 特性 | **mindmapix** | iMindMap / Ayoa | MindManager | XMind | Excalidraw / Miro |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **渐细有机贝塞尔分支** | ✅ | ✅ | ⚠️ | ⚠️ | ❌ |
| **导入 `.imx` + `.mmap` + `.mytx`** | ✅ | 仅 `.imx` | 仅 `.mmap` | ⚠️ | ❌ |
| **100% 本地优先（无需账号/云端）** | ✅ | ❌ | ⚠️ | ⚠️ | ⚠️ |
| **零后端 E2EE P2P 实时协作** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **工作空间 + 多级子导图下钻** | ✅ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| **分屏 `.md` / `.docx` / `.pdf` 阅读器** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **可扩展整洁架构插件系统** | ✅ | ❌ | ⚠️ | ❌ | ⚠️ |
| **价格与开源协议** | **免费 · MIT + Apache-2.0** | 付费 SaaS | 付费桌面版 | 免费增值 | 免费增值 SaaS |

---

## 整洁架构与模块化插件

`mindmapix` 严格执行向内依赖规则（每次提交由 [`cleanArchitecture.test.ts`](./src/__tests__/architecture/cleanArchitecture.test.ts) 自动校验）：**核心层（`MIT`）绝不反向导入插件层（`Apache-2.0`）**。

[内置插件注册表](./src/plugins/index.ts) 包含全部 16 个官方插件：

| 插件 (`src/plugins/*`) | 协议 | 功能说明 |
| :--- | :---: | :--- |
| `local-cothinker` | `Apache-2.0` | 本地 AI 模型接入与分支上下文对话 |
| `thought-space` | `Apache-2.0` | 思绪展开、预览与私密记录 |
| `attention-soundscapes` | `Apache-2.0` | 专注模式与环境声景 |
| `cognitive-physics` | `Apache-2.0` | 思维透镜与语义提示 |
| `scenario-guides` | `Apache-2.0` | 场景模板、主题指南与互动引导 |
| `work-tools` | `Apache-2.0` | 清单、手绘草图与[工作工具](./docs/work-tools.md) |
| `p2p-collab` | `Apache-2.0` | 无服务器 WebRTC + Yjs CRDT 实时协作、端到端加密、成员光标、独立撤销与 32 KB 附件流传输 |
| `branch-rotation` | `Apache-2.0` | 2D 子树树冠旋转（`↺` 球钮、实时 SVG 量角器罗盘 HUD、`45°/90°` 与 `Shift 15°` 吸附） |
| `sticky-clusters` | `Apache-2.0` | 自由便签、自动有机聚落轮廓、分支锚定、`Shift+拖拽` 克隆与 `Alt+拖拽` 叶节点转便签 |
| `media-content` | `Apache-2.0` | 画布多态媒体节点（无框图片、音频/视频播放器、文件卡片）与剪贴板/拖放智能导入 |
| `mermaid-diagrams` | `Apache-2.0` | 画布节点内嵌 Mermaid 图表、实时 Mermaid Studio 编辑器与 `.mmd` 分屏预览 |
| `portal-deck` | `Apache-2.0` | 跨星图子导图传送门面板、中心主题嵌套预览与快速传送导航 |
| `map-importers` | `Apache-2.0` | 客户端解析 MindManager (`.mmap`) 与 ThinkIt (`.mytx`) 导图文件 |
| `file-viewers` | `Apache-2.0` | 分屏文档预览：Markdown (`.md`)、Word (`.docx`/`.docs`)、PDF (`.pdf`) 及纯文本/代码 |
| `aqal-methodology` | `Apache-2.0` | AQAL 2.0 整合思维工作区（四象限罗盘、盲点雷达、Cynefin 路由与 63 套实践剧本） |
| `markdown-export` | `Apache-2.0` | 将层级结构、任务复选框、笔记、便签聚落、附件与跨分支连线导出为干净的 GFM Markdown (`.md`) |

所有插件均可在 **应用设置 → 模块化插件**（`Cmd/Ctrl + ,`）中随时开启或关闭。

---

## 快速开始

### 1. 一条命令本地运行 (`npx`)

无需克隆仓库或构建步骤，直接启动本地 MindMapix 服务（需 `Node.js >= 20`）：

```bash
npx mindmapix
```

在浏览器打开终端输出的地址（默认 `http://127.0.0.1:4173`）。内置 `/ws-signaling` 信令服务与磁盘导图扫描，支持 `--port`、`--lan` 和 `--no-open` 参数。

**从 localhost、Docker 或 Vite 邀请协作者：** 打开 **Live P2P**，启动互联网会话并点击 **复制链接**。访客直接打开 [GitHub Pages 版 MindMapix](https://vedariy.github.io/mindmapix/) 即可通过 Nostr 发现节点并建立 WebRTC 直连（请保持你的本地标签页开启，仅向信任的协作者分享密钥链接）。局域网 / VPN 环境可选择同服务器 WebSocket 信令。

### 2. Docker 一键自托管（GHCR，端口 `8080`）

```bash
docker run --rm -p 8080:8080 ghcr.io/vedariy/mindmapix:latest
```

访问 `http://localhost:8080`。多架构镜像（`linux/amd64`、`linux/arm64`）同时内置本地优先 PWA 与零知识 `/ws-signaling` WebRTC 中继（含 `/health` 健康检查）。

### 3. 一键安装离线桌面 / 移动应用 (PWA)

打开 **[vedariy.github.io/mindmapix](https://vedariy.github.io/mindmapix/)**（或你的自托管实例），在浏览器地址栏或菜单中点击 **安装应用**，即可作为独立离线 PWA 使用。

### 4. 本地源码开发（`Node.js >= 20`，`pnpm >= 9`）

```bash
git clone https://github.com/Vedariy/mindmapix.git
cd mindmapix
pnpm install
pnpm dev
```

访问 `http://127.0.0.1:5173`。常用命令：

```bash
pnpm typecheck       # TypeScript 严格类型检查
pnpm test            # Vitest 自动化测试套件
pnpm build           # 构建生产环境 SPA + PWA 到 dist/
pnpm signaling       # 可选独立 WebRTC 信令中继服务
```

---

## 常用快捷键

| 快捷键 | 操作 |
| :--- | :--- |
| `Tab` / `Insert` | 添加子级有机分支 |
| `Cmd/Ctrl + Shift + Enter` | 添加子级方框分支 |
| `Enter` / `Shift + Enter` | 添加同级分支（下方 / 上方） |
| `F2` 或直接输入 | 行内编辑当前选中分支或连线文字 |
| `Shift + 点击` / `Cmd/Ctrl + 点击` | 多选节点（批量样式与 `1. 2. 3.` 编号） |
| `空白处拖拽` / `中键` / `Space + 拖拽` | 平移画布（滚轮/双指缩放；`Shift + 拖拽` 或 `V` 框选） |
| `F` 或 `Cmd/Ctrl + 0` | 缩放适应整张导图 |
| `Shift + M` | 开关画布导航小地图 |
| `Cmd/Ctrl + K` | 打开/关闭大纲与实时搜索面板 |
| `F5` | 启动演示漫游模式 |
| `Cmd/Ctrl + /`（加 `Shift` 递归） | 折叠 / 展开选中子树 |
| `Alt + 1..4` / `Alt + 0` | 按层级折叠 / 展开全部节点 |
| `Alt + 拖拽`（分支/节点） | 重新挂载到新父节点，或将叶节点拖至空白处转为便签 |
| `Alt + 双击`（空白画布） | 在画布任意位置新建自由便签 |
| `Alt + P` / `Alt + L` | 固定节点（防自动排版移动）/ 锁定节点 |
| `Cmd/Ctrl + Z` / `Shift + Z` | 撤销 / 重做（P2P 协作中按成员隔离） |
| `Cmd/Ctrl + S` / `Cmd/Ctrl + O` | 保存 `.omx` / 打开 `.imx`、`.mmap`、`.mytx`、`.omx` |

---

## 许可协议与声明

- **核心引擎、编解码器与插件 SDK**（`src/core/`、`src/io/`、`src/components/`、`src/routes/`）：**[MIT License](./LICENSE)**
- **官方内置插件**（`src/plugins/*`）：**[Apache License 2.0](./src/plugins/LICENSE)**（详见 [`NOTICE`](./NOTICE)）

*`mindmapix` 为独立开源项目，与 OpenGenius、Ayoa、ThinkBuzan、MindManager 或 MyThoughts 无任何隶属、背书或赞助关系。文中提及的 `.imx`、`.mmap` 与 `.mytx` 仅用于说明对用户自有导图文件的本地互操作支持。*
