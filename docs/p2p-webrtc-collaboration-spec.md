# Спецификация P2P-коллаборации (Local-First CRDT Yjs + WebRTC)

Связанные документы:
- [mvp-specification.md](./mvp-specification.md) — базовая архитектура `mirMindMap` (`TanStack Store + Query + Router + IndexedDB`).
- [imindmap-reference-dossier.md](./imindmap-reference-dossier.md) — продуктовое досье режимов карты.

---

## 1. Принятые архитектурные решения

| Узел дизайн-дерева | Принятое решение |
| :--- | :--- |
| **1. Сигналинг WebRTC** | **Гибрид**: встроенный лёгкий WebSocket-ретранслятор (Vite middleware для dev/LAN/VPN + автономный скрипт ~60 строк для self-hosted) **с автоматическим фолбэком** на безсерверные публичные реле (`Trystero` / Nostr) для статического хостинга. |
| **2. CRDT и Undo/Redo** | **Поузловой мост `Y.Doc ↔ TanStack Store`**: отдельные `Y.Map` для `nodes`, `relationships`, `boundaries`, `assets`, `meta` и `settings` (без локальных `viewport` и `viewMode`). Персональный **`Y.UndoManager`** с фильтром по локальному `origin` — `Cmd/Ctrl+Z` откатывает только собственные шаги участника. Бинарный вектор `Y.Doc` сохраняется в `IndexedDB` для мержа после офлайн-правок. |
| **3. Картинки и бинарные ассеты** | **Вне `Y.Doc`**: в CRDT синхронизируется только `AssetMeta`, а сами `Uint8Array`-байты догружаются по запросу пира через отдельный чанкованный протокол поверх `RTCDataChannel` (**чанки по 32 КБ**, лимит **10 МБ** на файл) и кэшируются в `IndexedDB`. |
| **4. Доступ, E2EE и жизненный цикл** | **Opt-in запуск «Live P2P»**: по умолчанию карта 100% локальна. При старте генерируется ссылка `/map/$mapId#room=<roomId>&key=<base64url>`. Сигналинг видит только `SHA-256(roomId)` и зашифрованные `AES-GCM` конверты SDP/ICE. В MVP — равноправное редактирование по ссылке + кнопки *«Перевыпустить ключ»* и *«Остановить сессию»*. В конверт протокола и `Awareness` сразу закладывается поле `role: 'owner' | 'editor' | 'viewer'` под будущую ролевую модель. |
| **5. Присутствие (`Awareness`) и виды** | **Независимые `viewport` и `viewMode`** у каждого участника (один может работать в *Fast Capture*, другой — в *Органике* или *Радиусе*). На холсте отображаются цветные курсоры с именами, подсветка занятого узла (`«Имя печатает…»` с мягкой защитой от одновременного инлайн-ввода в один узел) и режим **«Следовать за участником»** по клику на его аватарку (включая ведение *Слайд-шоу*). |
| **6. NAT / VPN (STUN & TURN)** | Из коробки: публичные STUN (`stun:stun.l.google.com:19302`, `stun:stun.cloudflare.com:3478`) + локальные LAN/VPN ICE-кандидаты. В окне **Live P2P** — сворачиваемый блок **«Свой TURN-сервер»** (`urls`, `username`, `credential` с сохранением в `localStorage`) для строгих корпоративных NAT. |

---

## 2. Топология соединения и шифрования

```mermaid
flowchart LR
    HOST["Браузер А (IndexedDB + Y.Doc)"] <== "RTCDataChannel (Yjs deltas + Awareness + 32KB Asset Chunks)" ==> PEER["Браузер Б (IndexedDB + Y.Doc)"]
    HOST -. "AES-GCM SDP/ICE по SHA-256(roomId)" .-> SIG["WS Signaling (Local/Self-hosted) / Fallback Trystero"]
    SIG -. "AES-GCM SDP/ICE" .-> PEER
```

### 2.1. Формат ссылки и криптография Web Crypto API
- URL приглашения: `/map/<mapId>#room=<128-bit-id>&key=<128-bit-aes-key>`
- Из `key` через `crypto.subtle.importKey('raw', ..., 'AES-GCM')` создаётся ключ шифрования:
  1. Все signaling-сообщения (`offer`, `answer`, `ice-candidate`) шифруются `AES-GCM` со случайным `12-байтным IV`, так что даже публичное реле сигналинга не видит ни содержимого карты, ни IP-кандидатов в открытом виде.
  2. На сигналинг-канале подписка идёт на `topic = hex(SHA-256("mirmindmap:" + roomId))`.

---

## 3. Схема `Y.Doc` и протокол DataChannel

### 3.1. Структура `Y.Doc`
- `doc.getMap('meta')` — `title`, `author`, `createdAt`, `updatedAt`, `sourceImxVersion`
- `doc.getMap('settings')` — `backgroundColor`, `palette`, `branchThickness`, `levelFontSizes`, `gridVisible`, `controlPointsVisible`, `organicness`, `themeId` *(поля `viewport` и `viewMode` остаются строго локальными в `EditorState`)*
- `doc.getArray<string>('rootIds')` — упорядоченные корни `MultiMaps`
- `doc.getMap<Y.Map<unknown>>('nodes')` — узлы `MindNode` (поузловые транзакции)
- `doc.getMap<Record<string, unknown>>('relationships')` — стрелки связей
- `doc.getMap<Record<string, unknown>>('boundaries')` — облачные границы
- `doc.getMap<AssetMeta>('assets')` — метаданные бинарных вложений

### 3.2. Мультиплексирование сообщений в `RTCDataChannel`
Каждое бинарное сообщение в канале начинается с `1-байтного тега типа`:
- `0x01` — `YJS_SYNC_STEP_1 / STEP_2 / UPDATE` (`y-protocols/sync`)
- `0x02` — `YJS_AWARENESS` (`y-protocols/awareness`: `{ userId, name, color, role, cursorWorld, selectedNodeId, editingNodeId, viewMode, viewport, presentingSlideNodeId }`)
- `0x03` — `ASSET_REQUEST` (`JSON { assetId }`)
- `0x04` — `ASSET_CHUNK` (`header + chunkIndex + totalChunks + 32KB payload`)

---

## 4. Пользовательские сценарии (UX Flow)

1. **Старт комнаты хостом**:
   - Кнопка **«Live P2P»** в верхнем тулбаре открывает компактный поповер: поле имени/цвета участника, индикатор транспорта (*Локальный WS* / *Serverless Relay*), кнопка **«Скопировать секретную ссылку»**, список подключённых участников и сворачиваемый блок **«Настройки TURN»**.
2. **Вход гостя по ссылке на пустом браузере**:
   - Роут `/map/$mapId` при отсутствии карты в локальной `IndexedDB`, но при наличии `#room=...&key=...` в URL показывает экран рукопожатия *«Подключение к P2P-комнате…»* (с таймаутом и понятной подсказкой, если в комнате сейчас никого нет онлайн).
   - Как только `YJS_SYNC_STEP_2` получен, карта мгновенно отрисовывается и автосохраняется в `IndexedDB` гостя, а недостающие картинки фоново дотягиваются чанками по `0x03 / 0x04`.
3. **Следование за коллегой (`Follow Mode`)**:
   - Клик по круглой аватарке участника в верхней панели включает рамку *«Вы следуете за: Имя»* и плавно синхронизирует локальные `viewMode` и `viewport` с его `Awareness` (до первого ручного скролла/клика).
4. **Перевыпуск ключа / Завершение сессии**:
   - «Остановить сессию» закрывает `RTCPeerConnection`, очищает `#hash` из адресной строки и оставляет полную локальную копию карты. «Новая ссылка» генерирует свежие `roomId + key`, отсекая старую ссылку.
