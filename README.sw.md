<div align="center">

<a href="https://vedariy.github.io/mindmapix/">
  <img src="./docs/assets/hero-banner.svg" alt="mindmapix — Kihariri cha Ramani za Mawazo Asili cha Ndani Kwanza" width="100%" />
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
  <a href="https://vedariy.github.io/mindmapix/">🚀 Fungua Programu Moja kwa Moja</a>
  &nbsp;·&nbsp;
  <a href="./docs/user-guide.en.md">📖 Mwongozo wa Mtumiaji (EN)</a>
  &nbsp;·&nbsp;
  <a href="#kwa-nini-mindmapix">✨ Vipengele</a>
  &nbsp;·&nbsp;
  <a href="#kuanza-haraka">⚡ Kuanza Haraka</a>
  &nbsp;·&nbsp;
  <a href="#usanifu-safi-na-programu-jalizi-za-moduli">🧩 Programu-jalizi</a>
</h3>

<p>
  <a href="./README.md">🇬🇧 English</a>
  &nbsp;·&nbsp;
  <a href="./README.ru.md">🇷🇺 Русский</a>
  &nbsp;·&nbsp;
  <a href="./README.zh-CN.md">🇨🇳 简体中文</a>
  &nbsp;·&nbsp;
  <strong>🌍 Kiswahili</strong>
</p>

<p>
  Anza na swali, panga mawazo yako kwenye ramani, kisha endelea pale ulipoishia. MindMapix huhifadhi ramani moja kwa moja kwenye kivinjari chako bila akaunti. Unaweza kuhifadhi faili kwenye diski au kumwalika mtu mwingine kufanya kazi pamoja kwa wakati halisi.
</p>

</div>

---

## Dakika zako tano za kwanza na MindMapix

1. **Anza na swali.** Andika “Je, bustani yangu inaweza kukaa mwezi mmoja bila kumwagiliwa?” kwenye ukurasa wa mwanzo na ubonyeze **Enter** kufungua ramani. Ongeza matawi mawili: “Ninachojua” na “Cha kujaribu”. Au fungua [ramani ya mfano ya bustani](./docs/examples/garden.omx). Ili kuhifadhi dokezo na kubaki kwenye ukurasa wa mwanzo, chagua **Hifadhi dokezo** au bonyeza **Alt+Enter** (Option+Enter kwenye Mac).
2. **Panga jaribio.** Chagua tawi na ufungue **Zana** (`⌥⇧W` kwenye Mac, `Alt+Shift+W` kwenye Windows na Linux). Ongeza orodha hakiki au mchoro. [Mwongozo wa zana za kazi](./docs/work-tools.md) una mazoezi na maelekezo ya hiari ya MCP ya ndani.
3. **Endelea ulipoishia.** Fungua **Ramani zangu** ili kuona hali ya uhifadhi wa kila ramani. Nyota unazoficha bado hubaki kwenye maktaba. Hifadhi ramani za kivinjari kwenye diski kabla ya kufuta data ya tovuti.

### Panga kumbukumbu ya ramani kwenye diski

Fungua **Ramani zangu → Tafuta ramani kwenye diski** na uchague folda. Faili kutoka folda moja hukusanyika pamoja kama kundi la nyota, na ramani zenye mafundo mengi huonekana kama nyota kubwa zaidi. Chagua nyota kuona mipaka ya folda yake na mistari inayounganisha nakala zinazofanana.

Kwa utafutaji kwenye saraka ya nyumbani au diski nzima, [endesha MindMapix ndani ya kompyuta yako](#kuanza-haraka). Baada ya utafutaji kukamilika au kusimamishwa, chagua faili kwa njia yake:

| Kitufe | Matokeo |
| :--- | :--- |
| Nyota (Weka kuwa faili kuu) | Huweka nakala moja kama faili kuu yenye mng’ao wa dhahabu. Unaweza kubadilisha chaguo hili baadaye. |
| Kiungo | Hupatikana kwenye nakala nyingine baada ya kuchagua faili kuu. Huhamisha nakala rudufu kwenye taka ya mfumo na kuweka kiungo cha ishara (symlink) mahali pake — kuhariri kupitia kiungo hubadilisha faili kuu. |
| Taka | Huhamisha nakala rudufu kwenye taka ya mfumo. Faili ya pekee hubaki kwenye diski na hufichwa tu kwenye utafutaji unaofuata hadi irejeshwe kupitia orodha ya Taka. |

Kagua njia zote mbili kabla ya kuthibitisha mabadiliko kwenye diski. MindMapix huzuia kufuta au kubadilisha faili inayolengwa na kiungo cha moja kwa moja. Njia za viungo vilivyoundwa huhifadhiwa ndani katika `~/.mindmapix/links-v1`. Kichaguzi cha folda cha kivinjari hufanya kazi ya kusoma tu.

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/preview-organic-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/preview-organic-light.svg" />
    <img src="./docs/assets/preview-organic-light.svg" alt="Muonekano wa Ramani Asili ya mindmapix" width="96%" />
  </picture>
  <br />
  <sub><em>Imetengenezwa moja kwa moja na injini ya SVG ya Bezier ya <code>mindmapix</code> — hubadilika kiotomatiki kulingana na mandhari ya mwanga au giza ya GitHub.</em></sub>
</div>

---

## Kwa nini `mindmapix`?

| Uwezo | Unachopata mara moja |
| :--- | :--- |
| **🌿 Michoro Halisi ya Matawi Asili** | Matawi ya Bezier yanayopungua taratibu na mviringo unaoweza kurekebishwa, maandishi yanayofuata mkondo wa tawi, **kidhibiti cha fundo kinachobadilika kulingana na muktadha**, maumbo 9 ya visanduku, maumbo 6 ya wazo kuu, mipaka ya mawingu na beji zisizofunikana. |
| **🧭 Mzunguko wa 2D wa Matawi (`↺`)** | Zungusha matawi yote ya tawi lililopanuliwa katika 2D kamili ukitumia **dira ya pembe ya moja kwa moja** (`Shift` hatua za 15°, `Alt` huru, bofya `+45°`, `Alt+Bofya` rudisha) huku `Tab`, `Enter` na mpangilio otomatiki zikifuata mwelekeo mpya. |
| **🌳 Kukunja Mti na Kuunganisha Upya (`Alt+Buruta`)** | Kunja/panua matawi kwa kubofya mara moja (`−` / `+N`, `Alt+Bofya` kwa mti mzima), kukunja kwa viwango (`Alt+1..4`, `Alt+0` panua vyote), na **`Alt+Buruta`** kuhamishia tawi kwenye mzazi mpya au kuligeuza kuwa kijikaratasi huru. |
| **🗒️ Vijikaratasi Huru na Makundi Asili** | Weka vijikaratasi popote kwenye turubai — vilivyo karibu huungana kiotomatiki kuwa makundi yenye kichwa yaliyounganishwa na tawi la karibu, hupata nakala kwa `Shift+Buruta`, na hugeuka kuwa tawi kwa hatua moja ya Undo. |
| **📦 Uokoaji wa Kumbukumbu za Faili** | Fungua faili za **`.imx`** (v7 / v10 / v11), **MindManager (`.mmap`)**, **ThinkIt / MyThoughts (`.mytx`)**, **`.omx`**, na nakala rudufu kamili za **`.mindmapix.zip`** 100% ndani ya kivinjari — zikihifadhi ramani nyingi, madokezo, viungo, kazi, mahusiano na picha. |
| **🧠 Mionekano 4 Inayolandana** | Badili papo hapo kati ya **Asili (Organic)**, **Kapsuli (Speed Map)**, **Duara 360° (Radial)**, na **Mtiririko (Fast Capture)** juu ya grafu ileile. |
| **🏠 Mwanzo, Nafasi na Madokezo** | Bonyeza `Enter` kuunda ramani, `Alt+Enter` kuhifadhi dokezo, au `Shift+Enter` kuongeza mstari. Katika **Ramani zangu** unganisha nyota, vinjari maktaba na uhamishe nakala rudufu kamili. |
| **📄 Mwonekano wa Skrini Iliyogawanywa (Split-Screen)** | Bofya kiambatisho chochote `📎` (`.md`, `.mmd`, `.docx`/`.docs`, `.txt`, `.pdf`), dokezo la Markdown, rasilimali ya wavuti au kiungo cha YouTube (`youtube-nocookie`) kufungua **ramani upande wa kushoto na hakiki upande wa kulia**. |
| **📊 Chati za Mermaid na 🌀 Portal Deck** | Unda na uone **chati za Mermaid** moja kwa moja kwenye mafundo au kupitia Mermaid Studio; buruta wazo kuu juu ya fundo lingine kuliingiza kama ramani-ndogo iliyounganishwa, na tembelea milango ya ramani kupitia **Portal Deck**. |
| **🗺️ Ramani Ndogo (`Shift+M`) na Kuza kwa Upole** | Sogeza ramani kubwa kwa urahisi ukitumia **Ramani Ndogo ya Turubai** (`Shift+M`), **Gentle Zoom Optics**, mpangilio unaobadilika kulingana na ukuzaji na hifadhi ya muda ya jiometri. |
| **🔒 Hifadhi Iliyosimbwa ya `.omx` (RAM Pekee)** | Simba kumbukumbu nzima ya `.omx` (muundo, madokezo na viambatisho) kwa **AES-256-GCM + PBKDF2 (mizunguko 600,000)** na **Passkey za vikoa vingi (`ES256 + PRF`: Touch ID / YubiKey)**. Hifadhi iliyofunguliwa hukaa kwenye RAM pekee bila kuandika kwenye IndexedDB, picha za haraka, AI au P2P. |
| **🌍 Kiolesura cha Lugha Nyingi (`RU` · `EN` · `简体中文` · `Kiswahili`)** | Badilisha lugha papo hapo katika Mwanzo, Anga ya Ramani, Maktaba, Kihariri na Mipangilio kupitia faili za lugha zinazopakiwa kwa mahitaji na kuhifadhiwa kwa matumizi ya PWA nje ya mtandao. |
| **🔐 Ushirikiano wa P2P wa E2EE** | WebRTC + Yjs, vishale vya moja kwa moja, Undo huru kwa kila mtumiaji, ufuatiliaji wa kamera na utumaji wa viambatisho kwa vipande vya 32 KB. |

---

## Usanifu Safi na Programu-jalizi za Moduli

`mindmapix` inafuata kanuni kali ya utegemezi wa ndani (inayothibitishwa kiotomatiki na [`cleanArchitecture.test.ts`](./src/__tests__/architecture/cleanArchitecture.test.ts)): **Kiini (`MIT`) hakiagizi Programu-jalizi (`Apache-2.0`)**.

[Usajili wa ndani](./src/plugins/index.ts) unajumuisha programu-jalizi rasmi 16:

| Programu-jalizi (`src/plugins/*`) | Leseni | Uwezo |
| :--- | :---: | :--- |
| `local-cothinker` | `Apache-2.0` | Muunganisho wa mifumo ya AI ya ndani na mazungumzo ya tawi |
| `thought-space` | `Apache-2.0` | Makadirio ya mawazo, hakiki na maingizo ya faragha |
| `attention-soundscapes` | `Apache-2.0` | Sauti za umakini na mazingira tulivu |
| `cognitive-physics` | `Apache-2.0` | Lenzi za fikra na ishara za maana |
| `scenario-guides` | `Apache-2.0` | Ramani za matukio, vitabu vya mwongozo na mafunzo ya vitendo |
| `work-tools` | `Apache-2.0` | Orodha hakiki, michoro na [zana za kazi](./docs/work-tools.md) |
| `p2p-collab` | `Apache-2.0` | Ushirikiano wa moja kwa moja wa WebRTC + Yjs CRDT bila seva, E2EE, vishale na Undo ya kibinafsi |
| `branch-rotation` | `Apache-2.0` | Mzunguko wa 2D wa matawi (`↺`, dira ya SVG, kunasa 45°/90° na `Shift` 15°) |
| `sticky-clusters` | `Apache-2.0` | Vijikaratasi huru, makundi asili, kunakili kwa `Shift+Buruta` na kubadilisha tawi kuwa dokezo kwa `Alt+Buruta` |
| `media-content` | `Apache-2.0` | Picha zisizo na fremu, vicheza sauti/video, kadi za faili na ubandikaji mahiri |
| `mermaid-diagrams` | `Apache-2.0` | Chati za Mermaid ndani ya mafundo, kihariri cha Mermaid Studio na hakiki ya `.mmd` |
| `portal-deck` | `Apache-2.0` | Paneli ya milango ya ramani-ndogo, kuingiza wazo kuu na usogezaji wa haraka |
| `map-importers` | `Apache-2.0` | Uingizaji wa faili za MindManager (`.mmap`) na ThinkIt (`.mytx`) ndani ya kivinjari |
| `file-viewers` | `Apache-2.0` | Hakiki ya skrini iliyogawanywa kwa Markdown (`.md`), Word (`.docx`/`.docs`), PDF (`.pdf`) na maandishi |
| `aqal-methodology` | `Apache-2.0` | Ramani ya Fikra Jumuishi ya AQAL 2.0 (dira ya robo 4, rada, Cynefin na miongozo 63) |
| `markdown-export` | `Apache-2.0` | Uhamishaji safi wa matawi, orodha za kazi, madokezo na viambatisho kwenda GitHub-Flavored Markdown (`.md`) |

Programu-jalizi yoyote inaweza kuwashwa au kuzimwa papo hapo kupitia **Mipangilio ya programu → Programu-jalizi za moduli** (`Cmd/Ctrl + ,`).

---

## Kuanza Haraka

### 1. Kuendesha papo hapo kwa amri moja (`npx`)

Endesha MindMapix kwenye kompyuta yako bila kunakili msimbo wala kujenga (`Node.js >= 20`):

```bash
npx mindmapix
```

Fungua anwani itakayoonyeshwa (chaguo-msingi `http://127.0.0.1:4173`). Inajumuisha `/ws-signaling`, utafutaji wa ramani kwenye diski, na chaguo za `--port`, `--lan` na `--no-open`.

### 2. Kujiandalia seva kwa Docker (GHCR, Lango `8080`)

```bash
docker run --rm -p 8080:8080 ghcr.io/vedariy/mindmapix:latest
```

Fungua `http://localhost:8080`. Kontena ya usanifu mwingi (`linux/amd64`, `linux/arm64`) inajumuisha PWA ya nje ya mtandao na `/ws-signaling` (pamoja na `/health`).

### 3. Sakinisha kama Programu ya Nje ya Mtandao (PWA)

Fungua **[vedariy.github.io/mindmapix](https://vedariy.github.io/mindmapix/)** (au seva yako ya ndani) kisha ubofye **Install App** kwenye upau wa anwani wa kivinjari chako — `mindmapix` itasakinishwa na kufanya kazi kikamilifu bila mtandao.

### 4. Maendeleo ya Ndani (`Node.js >= 20`, `pnpm >= 9`)

```bash
git clone https://github.com/Vedariy/mindmapix.git
cd mindmapix
pnpm install
pnpm dev
```

Fungua `http://127.0.0.1:5173`.

```bash
pnpm typecheck       # Ukaguzi wa aina za TypeScript
pnpm test            # Majaribio ya Vitest
pnpm build           # Kujenga toleo la uzalishaji la SPA + PWA -> dist/
pnpm signaling       # Seva ya hiari ya ishara za WebRTC
```

---

## Njia za Mkato za Kibodi

| Njia ya Mkato | Kitendo |
| :--- | :--- |
| `Tab` / `Insert` | Ongeza tawi asili la mtoto |
| `Cmd/Ctrl + Shift + Enter` | Ongeza tawi la kisanduku |
| `Enter` / `Shift + Enter` | Ongeza tawi rika (baada / kabla) |
| `F2` au anza kuandika | Hariri maandishi ya tawi au muunganisho uliochaguliwa |
| `Shift + Bofya` / `Cmd/Ctrl + Bofya` | Chagua mafundo mengi kwa pamoja |
| `Buruta nafasi tupu` / `Space + Buruta` | Sogeza turubai (`Shift + Buruta` au `V` kuchagua kwa fremu) |
| `F` au `Cmd/Ctrl + 0` | Panga ramani nzima itoshe kwenye skrini |
| `Shift + M` | Onyesha / ficha ramani ndogo ya turubai |
| `Cmd/Ctrl + K` | Fungua / funga muhtasari na utafutaji wa moja kwa moja |
| `F5` | Anza hali ya uwasilishaji |
| `Cmd/Ctrl + /` (`Shift` kwa mti mzima) | Kunja / panua tawi na matawi yake |
| `Alt + 1..4` / `Alt + 0` | Kunja kwa kiwango cha 1..4 / Panua ramani yote |
| `Alt + Buruta` | Hamisha tawi kwa mzazi mpya au geuza jani kuwa kijikaratasi |
| `Alt + Bofya Mara Mbili` (nafasi tupu) | Unda kijikaratasi huru popote kwenye turubai |
| `Alt + P` / `Alt + L` | Bandika (zuia mpangilio otomatiki) / Funga fundo |
| `Cmd/Ctrl + Z` / `Shift + Z` | Tendua / Rudia (huru kwa kila mtumiaji katika P2P) |
| `Cmd/Ctrl + S` / `Cmd/Ctrl + O` | Hifadhi `.omx` / Fungua `.imx`, `.mmap`, `.mytx`, `.omx` |

---

## Leseni na Taarifa

- **Injini Kuu, Kodeki na SDK ya Programu-jalizi** (`src/core/`, `src/io/`, `src/components/`, `src/routes/`): **[MIT License](./LICENSE)**
- **Programu-jalizi Rasmi** (`src/plugins/*`): **[Apache License 2.0](./src/plugins/LICENSE)** (tazama [`NOTICE`](./NOTICE))

*`mindmapix` ni mradi huru wa chanzo huria na hauhusiani, haujaidhinishwa wala kufadhiliwa na OpenGenius, Ayoa, ThinkBuzan, MindManager au MyThoughts. Marejeleo ya miundo ya faili `.imx`, `.mmap` na `.mytx` yanaelezea uoanifu wa ndani na faili za watumiaji wenyewe.*
