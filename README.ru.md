<div align="center">

<a href="https://vedariy.github.io/mindmapix/">
  <img src="./docs/assets/hero-banner.svg" alt="mindmapix — Local-First редактор органических интеллект-карт" width="100%" />
</a>

<br />
<br />

[![CI & GitHub Pages](https://github.com/Vedariy/mindmapix/actions/workflows/ci-and-pages.yml/badge.svg)](https://github.com/Vedariy/mindmapix/actions/workflows/ci-and-pages.yml)
[![License: MIT + Apache-2.0](https://img.shields.io/badge/License-MIT%20%2B%20Apache--2.0-0284c7.svg)](./LICENSE)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5.7-3178c6.svg)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-149eca.svg)](https://react.dev/)

<h3>
  <a href="https://vedariy.github.io/mindmapix/">🚀 Открыть живое демо</a>
  &nbsp;·&nbsp;
  <a href="./docs/user-guide.md">📖 Руководство (Get Started)</a>
  &nbsp;·&nbsp;
  <a href="#ключевые-возможности">✨ Возможности</a>
  &nbsp;·&nbsp;
  <a href="#быстрый-старт">⚡ Быстрый старт</a>
  &nbsp;·&nbsp;
  <a href="#чистая-архитектура-и-плагины">🧩 Плагины</a>
  &nbsp;·&nbsp;
  <a href="./README.md">🇬🇧 English</a>
</h3>

<p>
  <strong>Local-First редактор органических интеллект-карт</strong> с нативным импортом <code>.imx</code> (v7–11), <strong>MindManager (<code>.mmap</code>)</strong> и <strong>ThinkIt (<code>.mytx</code>)</strong>, <strong>Пространствами (Workspaces) + вложенными подкартами</strong>, <strong>Split-Screen просмотром файлов</strong> и совместной работой <strong>WebRTC + Yjs E2EE</strong> без бэкенда и облачных БД.
</p>

</div>

---

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/preview-organic-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/preview-organic-light.svg" />
    <img src="./docs/assets/preview-organic-light.svg" alt="Превью органической карты mindmapix" width="96%" />
  </picture>
  <br />
  <sub><em>Отрендерено нативным SVG-движком <code>mindmapix</code> — автоматически подстраивается под светлую и тёмную тему GitHub.</em></sub>
</div>

---

## Ключевые возможности

1. **Органическая графика, 5-кнопочный пульт узла и фолдинг дерева**
   - Плавно сужающиеся ветки на кубических кривых Безье с настройкой крутизны изгиба, текстом строго над верхним контуром ветки и непересекающимися бейджами (`🗺️`, `📝`, `📎`, `🔗`, `📌`, `🔒`).
   - 5-кнопочный контекстный пульт узла (включая симметричную кнопку сворачивания `− / +N`), прямые индикаторы развилок на холсте (`Alt + клик` — рекурсивный фолдинг поддерева), быстрые уровни дерева (`⌥1..⌥4` и `⌥0` — развернуть всё), 9 семантических фигур блоков, 6 фигур центра, облачные границы и автонумерация (`1. 2. 3.`).
2. **Отсоединение веток (`Alt + перетаскивание`), заметки-листки и органические кластеры (`sticky-clusters`)**
   - Перетаскивайте любую ветвь/поддерево с зажатым `Alt` (`Option`) на другой узел для мгновенной **смены родителя** за 1 шаг `Undo`, либо выносите **крайний лист дерева** с `Alt` в пустое поле холста, чтобы превратить его в свободную **заметку-листок**.
   - Близкие заметки-листки автоматически объединяются в именованные органические кластеры с привязкой к ближайшей ветке, клонируются через `Shift + перетаскивание` и превращаются обратно в ветви дерева перетаскиванием на узел.
3. **Универсальный клиентский импорт `.imx` + `.mmap` + `.mytx` + `.omx` + бэкап `.mindmapix.zip`**
   - Полная распаковка в браузере без отправки на сервер: поддержка `MultiMaps`, плавающих тем, кастомных кривых Безье, HTML-заметок, гиперссылок, задач, перекрёстных связей и встроенных изображений.
   - Экспорт в векторный `.svg`, HiDPI `2x .png`, `.pdf`, `.opml`, `.omx`, GitHub-Flavored Markdown (`.md`) и полный архив библиотеки `.mindmapix.zip`.
4. **4 синхронизированных режима мышления над одним графом**
   - **Органика** · **Speed** · **Радиус 360°** · **Пузыри (Fast Capture)** с непересекающимися кластерами и переходом в карту в 1 клик.
5. **Пространства (Workspaces) + Вложенные Mind Maps (Sub-maps)**
   - Группируйте независимые контексты в цветные **Пространства** на двухпанельной главной странице и проваливайтесь вглубь сложных проектов через **вложенные карты**: выносите любое поддерево в дочернюю карту в 1 клик, переходите по бейджу `🗺️` и возвращайтесь по **хлебным крошкам**.
6. **Split-Screen просмотр прикреплённых файлов (`.md`, `.docx`/`.docs`, `.txt`, `.pdf`)**
   - Клик по иконке `📎` на ветке/связи или по файлу в инспекторе автоматически скрывает панель форматирования и делит экран на карту слева и просмотр документа справа (с перетаскиваемым разделителем ширины).
7. **Local-First приватность + совместная работа P2P E2EE**
   - Все карты и вложения хранятся локально в `IndexedDB v3` (название новой карты при сохранении по умолчанию берётся из текста первой центральной ноды; в Chromium поддерживается прямое сохранение в локальный файл `.omx` на диске).
   - **Live P2P** создаёт зашифрованную комнату `/map/<id>#room=<id>&key=<secret>` (`AES-256-GCM` ключ не покидает `#hash`), с живыми курсорами, персональным `Undo/Redo` и передачей бинарных ассетов чанками по 32 КБ.

---

## Быстрый старт

### 1. Мгновенный запуск через `npx` (0 зависимостей, ~850 КБ)

```bash
npx mindmapix
```

Запускает автономный локальный сервер со встроенным zero-knowledge WebRTC `/ws-signaling` ретранслятором и сразу открывает редактор в браузере (поддерживаются флаги `--port`, `--lan` для P2P в локальной сети, `--no-open`).

### 2. Запуск в Docker одной командой (GHCR, порт `8080`)

```bash
docker run --rm -p 8080:8080 ghcr.io/vedariy/mindmapix:latest
```

Откройте `http://localhost:8080`. Готовый мультиархитектурный образ (`linux/amd64`, `linux/arm64`) включает PWA-приложение и встроенный zero-knowledge ретранслятор `/ws-signaling` (плюс `/health`). Сборка из исходников:

```bash
docker build -t mindmapix .
docker run --rm -p 8080:8080 mindmapix
```

### 3. Установка как офлайн-приложения (PWA) в 1 клик

Откройте **[vedariy.github.io/mindmapix](https://vedariy.github.io/mindmapix/)** (или локальный сервер) и нажмите иконку **«Установить приложение»** в адресной строке браузера — встроенный Service Worker кэширует приложение для полноценной работы офлайн.

### 4. Локальная разработка (`Node.js >= 20`, `pnpm >= 9`)

```bash
git clone https://github.com/Vedariy/mindmapix.git
cd mindmapix
pnpm install
pnpm dev
```

Откройте `http://127.0.0.1:5173`.

```bash
pnpm typecheck       # Проверка типов TypeScript
pnpm test            # Автотесты Vitest (геометрия, фолдинг, история, листки-кластеры, .imx/.mmap/.mytx, UI, P2P, CLI/PWA, Clean Architecture)
pnpm build           # Продакшен-сборка SPA + PWA в dist/
pnpm signaling       # Опциональный автономный WebSocket-ретранслятор WebRTC сигналинга
```

---

## Чистая архитектура и плагины (`MIT` Ядро + `Apache-2.0` Плагины)

Проект соблюдает строгое правило направленности зависимостей (автоматически проверяется тестом [`cleanArchitecture.test.ts`](./src/__tests__/architecture/cleanArchitecture.test.ts)):

- **Ядро, кодеки и SDK плагинов ([MIT License](./LICENSE))** — `src/core/`, `src/io/`, `src/components/`, `src/routes/`
- **Официальные плагины ([Apache License 2.0](./src/plugins/LICENSE) и [`NOTICE`](./NOTICE))** — `src/plugins/*`:
  - `p2p-collab` — WebRTC + Yjs CRDT + AES-256-GCM E2EE
  - `sticky-clusters` — свободные заметки-листки с автоматическим объединением в органические кластеры, координатной привязкой к веткам, `Shift`-клонированием, кристаллизацией в ветви и обратной конвертацией крайних листьев дерева через `Alt + перетаскивание`
  - `map-importers` — импортёры MindManager (`.mmap`) и ThinkIt (`.mytx`)
  - `file-viewers` — Split-Screen просмотрщики `.md`, `.docx`/`.docs`, `.txt`, `.pdf`
  - `aqal-methodology` — рабочий режим AQAL Workspace 2.0 (4-квадрантный компас, радар слепых пятен, Cynefin, 63 практикума с Кентавр-промптами и диалектический синтез)
  - `markdown-export` — экспорт карты и привязанных кластеров заметок в GitHub-Flavored Markdown (`.md`)

Любой плагин можно включать и отключать на лету в **Настройках приложения → Модульные плагины** (`Cmd/Ctrl + ,`).

---

## Документация

- **[Полное руководство пользователя и Get Started (`docs/user-guide.md`)](./docs/user-guide.md)** · **[English Version](./docs/user-guide.en.md)**
- [Интегральная карта способов мышления AQAL 2.0](./docs/aqal-thinking-map.md) и [Библиотека из 63 практикумов](./docs/methodologies/README.md)
- [Спецификация P2P WebRTC + Yjs E2EE коллаборации](./docs/p2p-webrtc-collaboration-spec.md)
- [Спецификация формата `.imx` (v7–v11)](./docs/imx-format-specification.md)
