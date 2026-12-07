# Спецификация формата `.imx` (реверс-инжиниринг эталонного корпуса v7–v11)

Документ фиксирует точное внутреннее устройство файлов iMindMap `.imx` на основе анализа 7 реальных карт корпусного набора (версии модели `7.0.0`, `10.0.0` и `11.0.0`). Спецификация достаточна для написания 100%-совместимого браузерного парсера и импортёра без внешних серверных зависимостей.

---

## 1. Сводка эталонного демонстрационного набора (`fixtures/imx/`)

Публичный тестовый корпус генерируется скриптом [`scripts/generate-demo-imx.mjs`](../scripts/generate-demo-imx.mjs) и покрывает схемы версий `7.0.0`, `10.0.0` и `11.0.0`:

| Файл | Версия модели | Центральных идей (`floatingIdea`) | Органических веток (`branchNode`) | Веток-блоков (`branchBox`) | Особенности для тестов импортёра |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `Product_Launch_v11.imx` | `11.0.0` | 1 | 15 | 4 | Смешанная иерархия (`Central -> Box -> Organic/Box`), гиперссылка `WEB`, закреплённые узлы (`pinned`), метаданные задач (`Task`) |
| `System_Architecture_MultiMap_v10.imx` | `10.0.0` | **2** | 24 | 6 | **MultiMaps** (2 корня на одном холсте), кастомные контрольные точки изгиба (`Array as="points"`), обложка центра + 5 прикреплённых PNG (`<image>`), ссылки `WEB` и `FILE` |
| `Research_Notes_v7.imx` | `7.0.0` | 1 | 13 | 3 | Включённый флаг `controlPointsVisible="true"`, свёрнутая ветка (`collapsedBranch="1"`), 6 HTML-заметок (`<Notes>`), `HTMLLabel` и скрытый `<sketch visible="0">` |

---

## 2. Структура ZIP-контейнера `.imx`

Файл `.imx` — стандартный ZIP-архив (сжатие `DEFLATE`), идентичный по структуре для версий `7.0.0`, `10.0.0` и `11.0.0`:

```text
archive.imx
├── data.xml            # Граф карты в формате JGraphX / mxGraph (<mmGraphModel>)
├── mapmeta.xml         # Метаданные документа, тема, палитра, толщины веток и шкала шрифтов
├── mapappmeta.xml      # Состояние вьюпорта (ZoomLevel, MapView, OrganicLevel)
├── thumbnail.png       # Растровое превью всей карты (PNG RGBA)
└── data/               # Бинарные ассеты БЕЗ расширений (например, data/106447519)
```

> [!IMPORTANT]
> Файлы внутри каталога `data/` именуются числовыми идентификаторами без расширения (`106447519`, `192256096`). При распаковке в браузере MIME-тип ассета определяется по сигнатуре первых байтов (magic bytes): `89 50 4E 47` → `image/png`, `FF D8 FF` → `image/jpeg`, `47 49 46 38` → `image/gif`, `<svg` → `image/svg+xml`.

---

## 3. Топология графа `data.xml` (`mmGraphModel`)

Внутри iMindMap построен поверх модифицированного движка **JGraphX (`mxGraph`)**. Это определяет нетривиальный, но очень стройный способ хранения дерева:

```mermaid
flowchart LR
    FI["floatingIdea (vertex=1)"] -- "branch (edge=1, text на ребре!)" --> BN["branchNode (vertex=1, только x,y)"]
    FI -- "branch (edge=1, без текста)" --> BB["branchBox (vertex=1, x,y,w,h + text внутри блока!)"]
    BB -- "branch (edge=1, text на ребре!)" --> BN2["branchNode (vertex=1, только x,y)"]
    BN -- "parent=branch_id" --> IMG["image (vertex=1, offset от конца ветки)"]
```

### 3.1. Служебные слои `mxCell`
В начале `<root>` всегда идут две базовые ячейки mxGraph:
- Корневая ячейка графа: `<mxCell id="ROOT_ID"/>`
- Дефолтный слой холста: `<mxCell id="LAYER_ID" parent="ROOT_ID"/>`
Все элементы карты имеют `parent="LAYER_ID"`, кроме прикреплённых к веткам `<image>` и `<sketch>`, у которых `parent` указывает на `id` родительской ветки или центральной идеи.

### 3.2. Типы элементов в `<root>`

1. **`<floatingIdea vertex="1" id="..." style="...">`** — Центральная идея (корень дерева).
   - Если в карте несколько `<floatingIdea>`, на холсте отображается несколько независимых карт (**MultiMaps**).
   - Геометрия: `<mxGeometry x="..." y="..." width="..." height="..."/>` (верхний левый угол и габариты в пикселях холста).
   - Картинка центра задаётся в `style`: `image=106447519` → файл `data/106447519`.
   - Текст хранится в `<properties>` внутри самого `<floatingIdea>`.

2. **Органическая ветка = пара `<branch edge="1">` + `<branchNode vertex="1">`**:
   - `<branchNode id="N" vertex="1">` — **невидимая вершина-кончик ветки**, содержащая только координаты конца `<mxGeometry x="..." y="..."/>` (без ширины, высоты и свойств).
   - `<branch id="E" edge="1" source="PARENT_VERTEX_ID" target="N" style="edgeStyle=branchEdgeStyle;strokeColor=#0088ce;...">` — само ребро органической ветки.
   - **Ключевой нюанс**: текст, заметки, гиперссылки, шрифт, цвет и флаг свёрнутости органической ветки хранятся **на ребре `<branch>`**, а дочерние ветки следующего уровня подключаются к вершине-кончику `source="N"`.

3. **Ветка-блок (Box Branch) = пара `<branch edge="1">` + `<branchBox connectable="1">`**:
   - `<branchBox id="B" connectable="1" style="shape=rectangle;rounded=true;fillColor=#BFEFFF;strokeColor=#0088ce;strokeWidth=3;...">` — прямоугольный блок с явной геометрией `<mxGeometry x="..." y="..." width="..." height="..."/>`.
   - **Ключевой нюанс**: в отличие от органической ветки, текст, заметки и ссылки Box-ветки хранятся **внутри вершины `<branchBox>`**, а ведущее к ней ребро `<branch source="PARENT_VERTEX_ID" target="B">` является чисто соединительной линией без текста. Дочерние ветки выходят из `source="B"`.

4. **Прикреплённое изображение `<image vertex="1" parent="BRANCH_ID">`**:
   - Имеет относительную геометрию вдоль родительского ребра:
     ```xml
     <mxGeometry as="geometry" height="80.0" width="128.0" relative="1" x="1.0">
       <mxPoint as="offset" x="64.0" y="-130.24" />
     </mxGeometry>
     ```
   - `image=<id>` в атрибуте `style` ссылается на бинарный файл `data/<id>`.

5. **Свёрнутые ветки (`collapsedBranch="1"`)**:
   - У свёрнутого ребра `<branch>` выставлен атрибут `collapsedBranch="1"`.
   - У всех скрытых потомков в поддереве в XML проставлен атрибут `visible="0"`. При разворачивании ветки в редакторе поддерево снова становится видимым с сохранением всех своих координат.

---

## 4. Геометрия кривых и математика контрольных точек

### 4.1. Координатная система холста
- Ось `X` направлена вправо, ось `Y` — вниз (стандартные экранные координаты, единица = `1 px` при `zoom = 1.0`).
- Типичный центр карты в файлах iMindMap располагается в районе `(2500..4000, 1400..2200)`. При открытии карты камера центрируется по общему bounding box видимых элементов либо по первому `floatingIdea`.

### 4.2. Автоматическая кривая по умолчанию (`edgeStyle=branchEdgeStyle`)
Если внутри `<branch><mxGeometry>` нет массива `<Array as="points">`, форма кубической кривой Безье $(P_0, C_1, C_2, P_3)$ вычисляется автоматически из начальной точки $P_0 = (x_0, y_0)$ и конечной точки $P_3 = (x_3, y_3)$:

- **Для веток 1-го уровня** (выходящих из `floatingIdea`):
  - $P_0$ — центр (или точка пересечения эллипса) `floatingIdea`, $P_3$ — кончик `branchNode` (или ближняя боковая грань `branchBox`).
  - Ветка выходит радиально из центра и плавно выравнивается в горизонталь к концу:
    $$C_1 = \left(x_0 + 0.35 \cdot \Delta x,\; y_0 + 0.55 \cdot \Delta y\right), \quad C_2 = \left(x_0 + 0.65 \cdot \Delta x,\; y_3\right)$$
- **Для веток 2-го и более глубоких уровней** (выходящих из `branchNode` или боковой грани `branchBox`):
  - Ветка плавно отходит от родительского узла (S-образный изгиб на первой трети длины) и переходит в горизонтальную «полку» под текст на оставшихся двух третях:
    $$C_1 = \left(x_0 + 0.18 \cdot \Delta x,\; y_0 + 0.85 \cdot \Delta y\right), \quad C_2 = \left(x_0 + 0.45 \cdot \Delta x,\; y_3\right)$$

### 4.3. Пользовательские контрольные точки (`<Array as="points">`)
Когда пользователь вручную изгибает ветку, в `style` добавляется `noEdgeStyle=0`, а в `<mxGeometry relative="1">` записываются 2 относительные точки:

```xml
<mxGeometry as="geometry" relative="1" x="0.5">
  <Array as="points">
    <mxPoint x="0.24245612200619585" y="20.048032716657506" />
    <mxPoint x="0.5464995621973107" y="21.9573691658624" />
  </Array>
</mxGeometry>
```

Формула перевода каждой точки `(pt.x, pt.y)` в абсолютные координаты холста (проверено на `System_Architecture_MultiMap_v10.imx`):
- Пусть вектор хорды $\vec{d} = P_3 - P_0 = (\Delta x, \Delta y)$, длина $L = \sqrt{\Delta x^2 + \Delta y^2}$, единичный вектор вдоль хорды $\vec{u} = (\Delta x / L, \Delta y / L)$, нормаль (поворот на $+90^\circ$ в экранных координатах): $\vec{n} = (-u_y, u_x)$.
- Тогда абсолютная контрольная точка кривой:
  $$C_i = P_0 + \text{pt.x} \cdot \vec{d} + \text{pt.y} \cdot \vec{n}$$
  где `pt.x` $\in [0, 1]$ — доля пути вдоль хорды, а `pt.y` — знаковое перпендикулярное смещение в пикселях.

---

## 5. Стили, цвета, шрифты и свойства (`mapmeta.xml` + `properties`)

### 5.1. Парсинг строки `style` в `data.xml`
Атрибут `style` имеет формат `key1=val1;key2=val2`:
- `strokeColor=#0088ce` — цвет ветки или рамки блока.
- `fillColor=#BFEFFF` — цвет заливки `branchBox` или `floatingIdea`.
- `fontFamily=Helvetica Neue`, `fontSize=22`, `fontColor=#222222`.
- `fontStyle` — битовая маска Java AWT `Font`:
  - `0` = обычный (`normal`)
  - `1` = жирный (`bold`)
  - `2` = курсив (`italic`)
  - `3` = жирный курсив (`bold italic`)
- `branchBoxUserSized=true`, `branchBoxUserSizeWidth`, `branchBoxUserSizeHeight` — ручной размер блока.

### 5.2. Декодирование цветов и параметров темы из `mapmeta.xml`
В `mapmeta.xml` цвета хранятся как знаковые 32-битные целые числа Java (`java.awt.Color.getRGB()`):
```typescript
function decodeJavaColor(codeStr: string): string {
  const intVal = parseInt(codeStr, 10);
  const rgb = intVal & 0xffffff;
  return '#' + rgb.toString(16).padStart(6, '0');
}
// Background="-1" -> "#ffffff"
// Color id="1" code="-16742194" -> "#0088ce"
```

Дефолтная палитра темы Clean V4 (обнаружена во всех 7 файлах):
1. `#0088ce` (голубой)
2. `#92d400` (лаймово-зелёный)
3. `#ff6e00` (оранжевый)
4. `#c50084` (пурпурный)
5. `#2526a9` (индиго)
6. `#00af3f` (изумрудный)
7. `#d0103a` (рубиновый)
8. `#6e2585` (фиолетовый)

Параметры рендеринга из `<GraphicsOption>` и `<FontOption>`:
- `branch_thickness="35,5,1"` — три опорных значения толщины органических веток (px):
  - `35` — начальная толщина ветки 1-го уровня у края `floatingIdea`;
  - `5` — конечная толщина ветки 1-го уровня (и начальная толщина ветки 2-го уровня);
  - `1` — минимальная толщина кончика веток 2-го и последующих уровней.
- Шкала размеров шрифтов по уровням глубины (`<Font id="1..8">`): `28, 22, 18, 16, 15, 14, 13, 12` px.

### 5.3. Ключи `<properties>` на узлах и рёбрах

| Ключ `property` / `propertylist` | Назначение | Как обрабатывать при импорте |
| :--- | :--- | :--- |
| `com.thinkbuzan.gaia.cell.text` | Чистый UTF-8 текст ветки/узла | Основной источник `node.text` (выполнить `.trimEnd()`) |
| `com.thinkbuzan.gaia.entities.HTMLLabel` | HTML-разметка подписи (`CDATA`) | Использовать для извлечения инлайн-цветов/жирности при необходимости |
| `com.thinkbuzan.gaia.cell.order` | Порядковый индекс среди сиблингов (`1..N`) | Сортировать `childrenIds` по этому полю |
| `com.thinkbuzan.gaia.cell.creation.order` | Порядок создания ветки | Вспомогательный индекс |
| `com.thinkbuzan.gaia.cell.notes` | HTML-заметка внутри `<Notes>` | Санитизировать HTML (DOMPurify) и сохранять в `node.notesHtml` |
| `com.thinkbuzan.gaia.cell.hyperlinks` | Список `<hyperlink>` (`linkType`: `WEB` / `FILE`, `link`, `childMap`) | Сохранять в `node.links[]` |
| `com.thinkbuzan.gaia.cell.task` | `<com.thinkbuzan.gaia.entities.Task>` | Сохранять метаданные (`StartDate`, `DueDate`, `Priority`, `Completion`) без потери данных (passthrough) |
| `com.thinkbuzan.gaia.cell.spell` | Индексы спеллчекера iMindMap | Игнорировать |

---

## 6. Алгоритм браузерного импортёра `.imx`

1. Прочитать `File` / `ArrayBuffer` через `fflate.unzipSync(new Uint8Array(buffer))`.
2. Проиндексировать все записи `data/*`, определить их MIME-тип по magic bytes и сохранить `Blob` в локальное хранилище ассетов (IndexedDB).
3. Распарсить `mapmeta.xml` и `mapappmeta.xml` через `DOMParser` (`text/xml`): извлечь заголовок, фон, палитру `ColorOption`, `branch_thickness`, `ZoomLevel`.
4. Распарсить `data.xml`:
   - Собрать словари вершин (`floatingIdea`, `branchNode`, `branchBox`, `image`, `sketch`) и рёбер (`branch`).
   - Каждому `floatingIdea` сопоставить корневой узел `kind: 'central'` (добавить в `document.roots[]`).
   - Для каждого ребра `<branch source="S" target="T">`:
     - Если `T` — это `branchNode`: создать органический узел (`kind: 'organic'`), взяв `id = T.id`, координаты кончика из `T.mxGeometry`, а текст, стиль, заметки, ссылки, `collapsedBranch` и контрольные точки `Array` — из ребра `<branch>`.
     - Если `T` — это `branchBox`: создать узел-блок (`kind: 'box'`), взяв `id = T.id`, габариты, текст, стиль заливки/рамки, заметки и ссылки — из `T`, а контрольные точки подводящей ветки — из ребра `<branch>`.
   - Привязать дочерние `<image parent="BRANCH_ID">` к узлу, соответствующему ребру `BRANCH_ID`.
   - Отсортировать `childrenIds` каждого родителя по `com.thinkbuzan.gaia.cell.order`.
