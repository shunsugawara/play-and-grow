# LumiHop（ルミホップ）技術・ゲーム仕様書（SPEC.md）

## 1. プロジェクト概要と設計思想

**LumiHop** は、5歳および7歳の子どもが移動中のスマートフォン（片手・両手操作、**無音前提**）で遊ぶだけで、**認知（空間認識・ワーキングメモリ）・ことば（音読・読解・ひらがな/漢字筆順）・数（数量感覚・10の補数・さくらんぼ計算）**の3領域7つの力が自然に鍛えられるモバイルファーストのWebゲームアプリである。

### 設計原則
1. **学習とゲームの完全統合**: 「問題を解いたら進む」構造を排し、ゲームのコアアクション（ホップ・回転通過・軌道予測キャッチ・リズムなぞり書き・文節音読・オーブ合体ビーム）そのものが認知・国語・算数のトレーニングとなる。
2. **ノンバーバルUI（一人完結）**: 未就学児が長文説明を読めない前提で、ルール説明文を置かない。初回プレイや新メカニズム登場時に「指アイコン誘導＋視覚的お手本」を自動再生し、直感的にルールが伝わる構造にする。
3. **無音100%対応のJuice（手触り）＋ Web Audio / Web Speech 連携**:
   - 初期設定は無音（`muted: true`）。ミュート状態でもリズムと快感が伝わるよう、ビジュアルビート（脈動リング）、モーラ拍ドット発光、ヒットストップ（35〜45ms）、パーティクル、紙吹雪、ショックウェーブ、マイクロシェイクを全面採用する。
   - 音ON時はマスターバス（`sfxGain → voiceSumGain → LPF 3400Hz → DynamicsCompressor → masterGain`）経由の Web Audio API ペンタトニック音階シンセと、Web Speech API（`ja-JP` 優先・発話ダッキング対応）による読み上げが同期する。
4. **CUD（カラーユニバーサルデザイン）＆ 4時間帯ダイナミックテーマ**:
   - P型・D型色覚で混同しやすい配色への単独依存を避け、CUDセマンティックトークン（`--cud-sky`, `--cud-blue`, `--cud-orange`, `--cud-yellow`, `--cud-magenta` 等）と「形状・線種・パターン・アイコンバッジ」の二重符号化を併用する。
   - ホーム・図鑑画面は現在時刻に応じて4時間帯テーマ（`morning`: 5〜10時 / `day`: 11〜15時 / `evening`: 16〜18時 / `night`: 19〜4時）へ自動遷移し、ゲーム画面は視認性の高い深宇宙パレット（`#090d24`）で統一する。
5. **ゼロ依存・オフライン完結PWA**: 素のHTML / CSS / Vanilla JS（ES Modules）のみで構成。外部フレームワーク・ビルドツール・外部CDN（フォント含む）を一切使わず、`manifest.json` + Service Worker（`sw.js`）によりPWAとして完全オフライン起動できる。

---

## 2. 全7種の統合型ミニゲーム仕様（`GAME_IDS`）

カテゴリ構成（`GAME_CATEGORIES`）：
- **認知（`cognitive`）**: `starStep`, `spinGate`, `orbitCatch`
- **ことば・文字（`literacy`）**: `hiraganaBeat`, `kanjiSlash`, `readHop`
- **数理・算数（`math`）**: `numBeam`

### Game 1: StarStep（ほしのみち）— 記憶 × リズム空間ホップ
- **ファイル**: `js/games/starStepLogic.js`, `js/games/starStep.js`
- **セッション構成**: 全 **5ラウンド**（`TOTAL_ROUNDS = 5`）。獲得スターは `clamp(ceil(starsEarned / 2), 1, 3)`。
- **鍛える能力**: 視空間ワーキングメモリ（空間位置と順序の一時保持）、メンタルローテーション（盤面90°回転）、リズム同調。
- **ルールとアクション**:
  1. **Watchフェーズ**: `N×N`（3×3〜4×4）の星パッド上を流れ星がビートに合わせて順番に光り、星座の軌跡ラインを描いて消える。
  2. **Twistフェーズ（DDA `skill >= 5.5`、確率 0.35〜0.75）**: `twistPreview`（0.75秒）で予告後、`twist`（1.45秒：予兆0.30s＋90°回転0.85s＋定着0.30s）で盤面全体が視覚的に90°回転し、`go`（0.45秒）を経て回転後の座標で順番を再現する。
  3. **Playフェーズ**: 収縮するビートリングに合わせて星パッドをタップ。位置が合えば進行し、ビート一致で「PERFECT」黄金波紋＆コンボ上昇、ずれ時は「GOOD」で進行。
- **優しさとJuice**:
  - ミス時は罰せず、ルミが跳ね返り（`bounceBackT`）、正解パッドが脈動してヒントを出す。
  - 無操作 `2.8秒` で脈動ヒント、`4.5秒` または `2連続ミス`・セーフティ発動で指ガイドを再表示。Watch/Twist中の早期タップも優しい波紋で案内する。

### Game 2: SpinGate（くるくる ゲート）— 空間回転 × 並行記憶アクション
- **ファイル**: `js/games/spinGateLogic.js`, `js/games/spinGate.js`
- **セッション構成**: 全 **7ゲート**（`TOTAL_GATES = 7`）。獲得スターは `clamp(ceil(starsEarned / 2.5), 1, 3)`。
- **鍛える能力**: メンタルローテーション（心的回転）、図形同定、並行ワーキングメモリ（星雲カーテンで隠れたゲート形状・向きの保持と先読み処理）。
- **ルールとアクション**:
  1. 上部から全9種（Tier 1〜3）のポリオミノ型の穴が開いた「光るゲート」が迫ってくる。
  2. 下部の光るピースを操作する：
     - **タップ（または回転ボタン）**: 90°時計回りにスナップ回転（見た目等価比較 `isOrientationMatch` により対称形の正解向きをすべて許容）。
     - **左右スワイプ / レーンボタン**: 2〜3レーン間を素早く移動。
  3. **星雲記憶カーテン（DDA `skill > 2.5`）**: フィールド中段に星雲カーテンが出現し、通過中のゲートを隠す。直前に見た形状と向きを記憶したまま回転・移動して通り抜ける。
  4. **先読みプレビュー（DDA `skill >= 6.0`）**: 次のゲートのシルエットを画面上部に予告表示する。
- **優しさとJuice**:
  - 通過成功で45msヒットストップ＋ショックウェーブ＋加速ダッシュ。連続成功でフィーバー演出。
  - 不一致時もゲームオーバーにせず、正しい向きのゴーストを一瞬示し、3連続ミス救済時は次ゲート（`safetyAssistGates = 2`）でカーテン緩和＆操作ガイドを出す。

### Game 3: OrbitCatch（わーぷ キャッチ）— 軌道予測 × 順序記憶キャッチ
- **ファイル**: `js/games/orbitCatchLogic.js`, `js/games/orbitCatch.js`
- **セッション構成**: 全 **5オーダー**（`TOTAL_ORDERS = 5`）。獲得スターは `computeOrbitCatchStars(orderStars, superCatchCount)` = `clamp(ceil((orderStars + superCatchCount) / 2), 1, 3)`。
- **鍛える能力**: 空間軌道予測（移動ベクトルと壁反射角の予測）、順序記憶、実行機能（Go/No-Go抑制制御）。
- **ルールとアクション**:
  1. 上部宇宙ランチャーから星玉（⭐ / 💎 / 🌙）やトゲ玉（`hazard`）が発射され、左右の壁で0〜2回弾性反射しながら落下する。
  2. 発射後に未来軌道の点線予測ガイドを表示（DDA上昇で `guideRatio` が `1.0 → 0.22` に短縮）。
  3. オーダー（長さ1〜3）順に下部キャッチャーを左右ハイブリッドドラッグ（相対移動＋直接追従）で動かしてキャッチし、順番違いやトゲ玉は避ける。`memoryFade`（DDA `skill >= 4.5`）時はオーダー表示がフェードして記憶保持を要求（ミス時は1.4〜1.6秒再表示）。
  4. **スーパーキャッチ**: 2回以上壁反射したターゲット玉をキャッチすると特別ボーナスとしてスター計算に加点される。
- **優しさとJuice**:
  - 非対称ヒットボックス（正解玉 `+0.75R`、ハザード・誤順序玉 `+0.28R`）。
  - 低DDA（`skill < 3.5`）・初回オンボーディング・セーフティ救済時は磁気アシスト（`getMagnetAssistConfig`）が発動し、正解ターゲット玉のみキャッチャー直上で優しく引き寄せる。

### Game 4: HiraganaBeat（ひらがな ビート）— ひらがな筆順 × リズム魔法アクション
- **ファイル**: `js/games/glyphData.js`, `js/games/traceLogic.js`, `js/games/traceRhythm.js`
- **セッション構成**: 全 **4文字**（`TOTAL_CHARS = 4`、4文字目は高画数優先ボス文字）。獲得スターは `clamp(ceil(starsEarned / 1.5), 1, 3)`。
- **収録コンテンツ**: **全42字**（`HIRAGANA_GLYPHS`：Tier 1 基本1〜2画 **22字** / Tier 2 2〜4画 **20字**）。各文字に読み・連想単語・絵文字・終端筆遣い（`endTypes`: `"stop"` とめ / `"sweep"` はらい / `"hook"` はね）を定義。
- **鍛える能力**: ひらがなの正しい筆順・とめ/はらい/はねの運筆感覚・字形バランス・リズム同調。
- **ルールとアクション**:
  1. 書き順番号と光の星に沿って1画ずつ指でなぞると、魔法ビームが上部のモンスターにヒットし、全画描き切ると連想絵文字に浄化される。
  2. Centripetal Catmull-Rom 補間（`CORNER_COS_THRESHOLD = 0.12` で折れ角を保持）＋22点リサンプリング（`TRACE_SAMPLE_COUNT = 22`）で単調前進・Template Recall を厳密判定。ビート一致（`beatDist <= 0.28`）で「PERFECT」黄金斬撃になる。
  3. **速度連動毛筆レンダリング（`computeBrushWidthFromSpeed`）**: ゆっくり丁寧な運筆は太く（最大1.42倍）、素早いはらいは鋭く細く（最小0.40倍）、入筆0〜75msはタメの太さを保証する。
  4. **「光の筆」フルおてほん再生＆心眼モード**: `👀 おてほん再生` ボタンで1画目から長さ比例の滑走タイムライン（`buildStrokeDemoTimeline`）を再生。高DDA（`ghostGuide`: `skill >= 6.0`）では記憶フェーズ後に薄いガイドになり、`memoryNoHint`（`skill >= 8.0`）ではヒントなし記憶書きに挑戦する。

### Game 5: KanjiSlash（かんじ スラッシュ）— 小1漢字筆順 × リズム剣閃アクション
- **ファイル**: `js/games/glyphData.js`, `js/games/traceLogic.js`, `js/games/traceRhythm.js`
- **セッション構成**: 全 **4文字**（`TOTAL_CHARS = 4`、4文字目は漢字精霊ボス）。獲得スターは `clamp(ceil(starsEarned / 1.5), 1, 3)`。
- **収録コンテンツ**: **全49字**（`KANJI_GLYPHS`：Tier 1 1〜3画 **17字** / Tier 2 4〜8画 **32字**）。文部科学省『筆順指導の手びき』完全準拠（HiraganaBeatと合わせ全91字を共通エンジンで評価）。
- **鍛える能力**: 小学1年生漢字の標準筆順、空間構造把握、記憶書き。
- **ルールとアクション**: HiraganaBeat と共通の `TraceRhythmGame`（`mode: "kanji"`）上で、光剣スラッシュ演出により漢字精霊を撃破する。逆書き・始点外れは `detectEarlyTraceMistake` が即座に無罰で検知し、始点リングと指デモで正しい筆順・向きを優しく教える。また `computeEffectiveReactionMs` により、丁寧になぞって時間がかかった場合も正確性が高ければDDAが不当に下がらないよう補正する。

### Game 6: ReadHop（よんで ぴょん！）— 音読 × 読解アクション
- **ファイル**: `js/games/readHopLogic.js`, `js/games/readHop.js`
- **セッション構成**: 全 **4話**（`TOTAL_STORIES = 4`、4ジャンル分散＆同解答重複なし）。
- **収録コンテンツ**: **全36話**（`READ_STORIES`：Tier 1 ひらがな中心 **12話** / Tier 2 小1漢字＋ふりがな **12話** / Tier 3 小1後半2文物語 **12話**）。各Tierは4ジャンル（`song` 季節のうた / `nature` 生き物観察 / `story` 2文構成ミニ物語 / `wordplay` ことばあそび 各3話）で構成。漢字は文科省 第1学年配当漢字 **80字**（`GRADE1_KANJI_LIST`）のみを使用し、全漢字に `<ruby>` ふりがなを付与する。
- **鍛える能力**: 文節区切りの流暢な音読、小1漢字の読み、文章読解とワーキングメモリ。
- **ルールとアクション**:
  1. 絵本シート上の分かち書き文節を1文節ずつ読みながらタップすると、上部Canvasのルミが星パッド間をホップする。
  2. **モーラ（拍）単位評価**: `splitReadingTokens` / `splitChunkMoras` が拗音（ゃゅょ等）を直前文字と結合して1拍として計測。`evaluateReadRhythm` が1拍あたり所要時間 `avgMsPerMora`（Tier 1理想帯 `360..950ms`、Tier 2+ `240..700ms`）と均一性（変動係数 `cv`）から音読リズム星（★1〜3）と肯定ラベル（`♪ ぴったりリズム！` / `⚡ すらすら！` / `🐢 じっくりていねい！`）を判定する。
  3. **読解クイズ＆音声同期**: 最後まで読むとお話の問いに合う絵の星バブルが3択（正解1＋ダミー2）で浮上し、タップキャッチでクリア。音ON時は「🔊 きく」「🔊 ぜんぶ」で `SoundSynth.speakJapanese` によるお手本読み上げとモーラ拍の波打ちバウンスが同期し、無音時もモーラドットの発光ウェーブでリズムが伝わる。
  4. **フィナーレ＆スター**: 4話完読後に合計文字（モーラ）数・リズム評価を表示し、`computeReadSessionSummary`（クイズ初見正解 60% ＋ 平均リズム星 40%）で ★1〜3 を算出する。

### Game 7: NumBeam（かずの びーむ！）— 数量感覚 × 10の補数 × さくらんぼ計算アクション
- **ファイル**: `js/games/numBeamLogic.js`, `js/games/numBeam.js`
- **セッション構成**: 全 **8ウェーブ**（`NUMBEAM_SESSION_WAVES = 8`）。獲得スターは `computeNumBeamStars(firstTryClears, 8)`（初見クリア率 `>= 85%` で ★3、`>= 50%` で ★2、最低 ★1 保証）。
- **4Tier 段階カリキュラム**:
  1. **Tier 1（`subitize`, `skill < 2.5`）**: サブタイジング（`1..5` はサイコロ対称配置、`skill >= 2.1` は `6..9` の「5のまとまり」2列配置）。数え上げずに瞬時に量をとらえて同じ数のオーブを発射。
  2. **Tier 2（`make10`, `2.5 <= skill < 4.2`）**: 5のまとまり＆10の補数（`base + ? = 10`）。前半（`skill < 3.3`）は `base ∈ [5..9]`、後半は `[1..9]`。
  3. **Tier 3（`carryAdd`, `4.2 <= skill < 6.8`）**: くり上がりたし算（`6..9 + 2..9 = 11..18`）。**さくらんぼ二段階発射**（まず `10 - base` で10を作り「★10!」祝福＋ブロック押し戻し、次に残りを発射）と、手元オーブを合体させた**一撃撃破**の2通り解法を100%保証。
  4. **Tier 4（`borrowSub`, `skill >= 6.8`）**: くり下がりひき算（`minuend ∈ [11..18]`, `subtrahend ∈ [2..9]`, `answer ∈ [2..9]`）。減加法（`10 - subtrahend + ones`）に基づく合体撃破または直接発射。
- **ルールと操作・安全設計**:
  - **発射**: 手元オーブ（3〜5個）をタップまたは上向きフリックでレーザービーム発射。
  - **オーブ合体＆分解（`allowMerge`: `skill >= 1.8`）**: オーブを別のオーブへドラッグして合体（最大値 `NUMBEAM_ORB_MAX_VALUE = 18`、超過時は無罰バウンス）。合体済みオーブは右上 `✂` バッジタップ（最小タッチ径44px保証）または **0.55秒長押し（`LONG_PRESS_SPLIT_SEC = 0.55`）** で元パーツへ手動分解できる。
  - **10フレーム＆ドット支援**: `showTenFrame`（`skill < 7.8`）で2列×5マスの10フレーム（`getSubitizeDotLayout`）をブロック内に表示し、オーブ上ドット（`showDotsOnOrb`: `"full"` / `"partial"` / `"none"`）で数量感覚を視覚支援する。
  - **Solvable Guarantee ＆ 無罰救済**: 生成時に `isWaveSolvable` 相当の解法を100%保証。オーバーシュート（超過）時は罰せず元パーツに分解して手元へバウンス返却し、誤合体・途中チャージによる解不能も `_ensureSolvableHand` が自動分解・補充してソフトロックを根絶する。ブロック下限到達時も上空へ押し戻し、段階アシスト（無操作3.0秒脈動・5.0秒指ガイド・1ミス/セーフティで10フレーム再点灯）を発動する。

---

## 3. 動的難易度調整（DDA）＆ 能力分析アルゴリズム仕様

### 3.1 プロファイル初期値（`PROFILES`）
ホーム画面上部の動物アイコン＋ひらがな表記で即時切替可能。各プロファイル × ゲーム単位で連続スキル値 $S \in [0.0, 10.0]$ を保持する。
- **ひよこ（`chick` / 🐣 / 5さい）**: $S_0 = 1.5$
- **きつね（`fox` / 🦊 / 7さい）**: $S_0 = 4.5$
- **ねこ（`cat` / 🐱 / じゆう）**: $S_0 = 2.5$

### 3.2 ゲーム別DDA重み（`GAME_DDA_WEIGHTS`）
1セッションあたりの試行回数がゲームにより異なるため、1セッション全問正解時のスキル上昇が概ね `+1.0 〜 +1.5` に揃うよう重み $w$ を定義する：
- `starStep`: `1.0`
- `readHop`: `1.0`
- `spinGate`: `0.75`
- `orbitCatch`: `0.65`
- `numBeam`: `0.65`
- `hiraganaBeat`: `0.35`
- `kanjiSlash`: `0.35`

### 3.3 試行ごとのスキル更新数式（`updateDDAState`）
各試行（成功またはミス）終了時に反応時間と連続状況からスキルを更新する（`SKILL_MIN = 0.0`, `SKILL_MAX = 10.0`）。なお、各ゲーム開始時に `resetSessionMissStreak()` で `missStreak` を `0` にリセットし、前回セッションからの持ち越しを防ぐ。

- **成功時**（$\eta_{\text{up}} = 0.35$）:
  $$r = \text{clamp}\left(\frac{T_{\text{target}} - T_{\text{react}}}{T_{\text{target}}},\ -0.3,\ 1.0\right)$$
  $$p_{\text{hit}} = 0.50 + 0.40 \cdot r + 0.15 \cdot \frac{\min(\text{streak}, 4)}{4}$$
  $$S_{t+1} = \text{round2}\left(\text{clamp}\left(S_t + \eta_{\text{up}} \cdot p_{\text{hit}} \cdot w,\ 0.0,\ 10.0\right)\right)$$
  （平均反応時間は指数移動平均 `prevAvgMs * 0.8 + reactionMs * 0.2` で更新）

- **失敗時**（$\eta_{\text{down}} = 0.50$ ＋ 周期発動セーフティドロップ）:
  $$p_{\text{miss}} = -\left(0.60 + 0.25 \cdot \min(\text{missStreak} - 1,\ 2)\right)$$
  $$\Delta_{\text{safety}} = \begin{cases} 0.50 \cdot w & (\text{missStreak} \ge 3 \text{ かつ } \text{missStreak} \bmod 3 = 0) \\ 0 & (\text{それ以外}) \end{cases}$$
  $$S_{t+1} = \text{round2}\left(\text{clamp}\left(S_t + \eta_{\text{down}} \cdot p_{\text{miss}} \cdot w - \Delta_{\text{safety}},\ 0.0,\ 10.0\right)\right)$$
  3連続・6連続…の周期のみ `safetyTriggered = true` と $\Delta_{\text{safety}}$ を発動し、4〜5連続ミス時の連続暴落を防止しつつ視覚ガイドやアシストを一時再点灯する。

### 3.4 スキル値 $S \in [0, 10]$ → 全7ゲーム連続パラメータマッピング
正規化係数 $u = S / 10 \in [0, 1]$ を用いて各ゲームのパラメータを決定論的に算出する（`js/core/dda.js` 実測値と完全一致）。

| ゲーム | パラメータ | $S=0.0$ | $S=5.0$ | $S=10.0$ | 算出ルール（`js/core/dda.js`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **StarStep** | `gridSize` | `3` | `3` | `4` | `s >= 6.5 ? 4 : 3` |
| | `sequenceLength` | `2` | `4` | `6` | `Math.round(2 + 4 * u)` |
| | `bpm` | `76` | `96` | `116` | `Math.round(76 + 40 * u)` |
| | `rotateTwist` | `false` | `false` | `true` | `s >= 5.5`（`rotateChance`: `0.35〜0.75`） |
| | `hintPulse` | `1` | `0.3` | `0` | `round2(clamp(1.0 - u * 1.4, 0, 1))` |
| | `targetReactionMs` | `1650` | `1325` | `1000` | `Math.round(1650 - 650 * u)` |
| **SpinGate** | `lanes` | `2` | `3` | `3` | `s >= 3.0 ? 3 : 2` |
| | `fallSpeed` (px/s) | `85` | `150` | `215` | `Math.round(85 + 130 * u)` |
| | `shapeTier` | `1` | `2` | `3` | `s < 3.0 ? 1 : (s < 6.5 ? 2 : 3)` |
| | `curtainOpacity` | `0` | `0.59` | `0.98` | `s<=2.5 ? 0 : s<4.5 ? round2(((s-2.5)/2)*0.55) : round2(clamp(0.55+((s-4.5)/5.5)*0.43, 0.55, 0.98))` |
| | `curtainBottomRatio` | `0.48` | `0.5` | `0.58` | `s < 3.5 ? 0.48 : round2(clamp(0.48 + ((s - 3.5) / 6.5) * 0.10, 0.48, 0.58))` |
| | `previewNext` | `false` | `false` | `true` | `s >= 6.0` |
| | `targetReactionMs` | `2400` | `1900` | `1400` | `Math.round(2400 - 1000 * u)` |
| **OrbitCatch** | `ballSpeed` (px/s) | `150` | `250` | `350` | `Math.round(150 + 200 * u)` |
| | `maxBounces` | `0` | `1` | `2` | `s < 2.5 ? 0 : (s < 6.0 ? 1 : 2)` |
| | `guideRatio` | `1` | `0.57` | `0.22` | `round2(clamp(1.0 - 0.85 * u, 0.22, 1.0))` |
| | `orderLength` | `1` | `2` | `3` | `s < 3.5 ? 1 : (s < 7.0 ? 2 : 3)` |
| | `memoryFade` | `false` | `true` | `true` | `s >= 4.5` |
| | `hazardChance` | `0.15` | `0.29` | `0.42` | `round2(clamp(0.15 + 0.27 * u, 0.15, 0.42))` |
| | `catcherWidthRatio` | `0.28` | `0.24` | `0.2` | `round2(clamp(0.28 - 0.08 * u, 0.18, 0.28))` |
| | `targetReactionMs` | `2000` | `1625` | `1250` | `Math.round(2000 - 750 * u)` |
| **HiraganaBeat** / **KanjiSlash** (`getTraceRhythmParams`) | `bpm` | `78` | `97` | `116` | `Math.round(78 + 38 * u)` |
| | `tolerance` | `0.18` | `0.162` | `0.145` | `Math.round(clamp(0.18 - 0.035 * u, 0.145, 0.18) * 1000) / 1000` |
| | `maxTier` | `1` | `2` | `2` | `s >= 3.2 ? 2 : 1` |
| | `ghostGuide` | `false` | `false` | `true` | `s >= 6.0` |
| | `memoryNoHint` | `false` | `false` | `true` | `s >= 8.0` |
| | `guideOpacity` | `0.85` | `0.85` | `0.17` | `ghostGuide ? round2(clamp(0.45 - (s - 6.0) * 0.07, 0.16, 0.45)) : 0.85` |
| | `targetReactionMs` | `3200` | `2600` | `2000` | `Math.round(3200 - 1200 * u)` |
| **ReadHop** (`getReadHopParams`) | `maxTier` | `1` | `2` | `3` | `s < 2.8 ? 1 : (s < 5.8 ? 2 : 3)` |
| | `rubyOpacity` | `0.95` | `0.84` | `0.45` | `s <= 4.0 ? 0.95 : round2(clamp(0.95 - ((s - 4.0) / 4.5) * 0.50, 0.45, 0.95))` |
| | `bubbleFloatSpeed` | `1.6` | `2.3` | `3` | `round2(1.6 + 1.4 * u)` |
| | `targetReactionMs` | `2800` | `2250` | `1700` | `Math.round(2800 - 1100 * u)` |
| **NumBeam** (`getNumBeamParams`) | `tier` | `1` | `3` | `4` | `s < 2.5 ? 1 : (s < 4.2 ? 2 : (s < 6.8 ? 3 : 4))` |
| | `mode` | `subitize` | `carryAdd` | `borrowSub` | Tier 1:`subitize` / 2:`make10` / 3:`carryAdd` / 4:`borrowSub` |
| | `maxTarget` | `5` | `18` | `18` | Tier 1: `s >= 2.1 ? 9 : 5` / Tier 2: `10` / Tier 3-4: `18` |
| | `orbCount` | `3` | `4` | `5` | `s < 2.2 ? 3 : (s < 5.5 ? 4 : 5)` |
| | `allowMerge` | `false` | `true` | `true` | `s >= 1.8` |
| | `showDotsOnOrb` | `full` | `partial` | `none` | `s < 3.8 ? "full" : (s < 6.5 ? "partial" : "none")` |
| | `dotOpacity` | `1` | `0.76` | `0` | `s < 3.8 ? 1.0 : (s < 6.5 ? round2(clamp(1.0 - ((s - 3.8) / 2.7) * 0.55, 0.45, 1.0)) : 0)` |
| | `showTenFrame` | `true` | `true` | `false` | `s < 7.8` |
| | `fallSpeed` (px/s) | `26` | `43` | `60` | `Math.round(26 + 34 * u)` |
| | `targetReactionMs` | `4200` | `3400` | `2600` | `Math.round(4200 - 1600 * u)` |

### 3.5 保護者ダッシュボード用 5大能力レーダー＆2大認知指標・2行コーチング
1. **5大能力レーダーチャート（`FIVE_ABILITY_AXES`・`computeFiveAbilityScores`）**:
   上頂点から時計回りに5軸（0〜100点）を算出。未プレイ軸にはプロファイルの `baselineSkill`（年齢めやすポリゴン：`15 / 45 / 25` 点）を補完し、実力ポリゴンと比較描画する。
   - **空間認識（`spatial`, `#38bdf8`）**: $0.45 \cdot S_{\text{spinGate}} + 0.35 \cdot S_{\text{orbitCatch}} + 0.20 \cdot S_{\text{starStep}}$
   - **ワーキングメモリ（`workingMemory`, `#fde047`）**: $0.40 \cdot S_{\text{starStep}} + 0.25 \cdot S_{\text{spinGate}} + 0.20 \cdot S_{\text{orbitCatch}} + 0.15 \cdot S_{\text{numBeam}}$
   - **筆順 / 書字（`writing`, `#fb923c`）**: $0.50 \cdot S_{\text{hiraganaBeat}} + 0.50 \cdot S_{\text{kanjiSlash}}$
   - **音読 / 読解（`reading`, `#2dd4bf`）**: $1.00 \cdot S_{\text{readHop}}$
   - **数理感覚（`math`, `#a78bfa`）**: $1.00 \cdot S_{\text{numBeam}}$
   - 最も得意な軸（`strongestAxis`）と次の伸びしろ軸（`growthFocusAxis`：未プレイ軸があれば最初の未プレイ軸、全軸プレイ済みなら `strongestAxis` 以外の最低スコア軸）を自動特定し、頂点・ピルの双方向タップで詳細アドバイスを表示。

2. **2大認知ドメイン指標（`computeDomainScores`）**:
   後方互換を保ちつつ全7ゲームを段階統合した総合指標（0〜100）。`traceAvg = (S_hiraganaBeat + S_kanjiSlash) / 2` とおくと、全7ゲーム有効時の算出式は次の通り：
   - $\text{baseSpatial} = 0.30 \cdot S_{\text{spinGate}} + 0.25 \cdot S_{\text{orbitCatch}} + 0.18 \cdot S_{\text{starStep}} + 0.17 \cdot \text{traceAvg} + 0.10 \cdot S_{\text{readHop}}$
   - $\text{baseWM} = 0.30 \cdot S_{\text{starStep}} + 0.20 \cdot S_{\text{orbitCatch}} + 0.15 \cdot S_{\text{spinGate}} + 0.15 \cdot \text{traceAvg} + 0.20 \cdot S_{\text{readHop}}$
   - $\text{spatial} = \text{clamp}(\text{round}((0.88 \cdot \text{baseSpatial} + 0.12 \cdot S_{\text{numBeam}}) \cdot 10),\ 0,\ 100)$
   - $\text{workingMemory} = \text{clamp}(\text{round}((0.82 \cdot \text{baseWM} + 0.18 \cdot S_{\text{numBeam}}) \cdot 10),\ 0,\ 100)$

3. **2行コーチングアドバイス（`buildParentCoachingAdvice`）**:
   初期ダミー点 `history[0]` を除外した実プレイ履歴（`hist.slice(1)`）のみを参照し、通算正答率 `effectiveAcc` に基づく4象限トーン（未プレイ `unplayed` / 好調 `high`: $\ge 85\%$ / 安定 `steady`: $70\sim 84\%$ / 挑戦中 `effort`: $< 70\%$）× プロファイル（`chick` / `fox` / `cat`）× 当日実績・最大コンボ・伸び幅（`deltaSkill`）から、日本語2行（`praiseLine` 褒めポイント＋`adviceLine` 声かけ＆おすすめゲーム `focusGameId`）を純粋生成する。

---

## 4. 育成・デイリー・保護者管理・おやすみ・画面遷移仕様

### 4.1 きょうの 3つの ぼうけん（デイリーミッション）＆ 7日スタンプ
- **デイリー生成（`generateDailyMissions`）**: `(dateKey, profileId)` の FNV-1a 32bitハッシュ（`hashDateProfileSeed`）から決定論的に3ミッションを生成。認知領域から1枠、ことば領域から1枠、残り5ゲーム（`numBeam` は `1.8倍` 重み）から1枠を選出し、プロファイル別の年齢重みと目標タイプ（`play` 回数 / `stars` スター獲得 / `combo` コンボ達成）を割り当てる。
- **全クリア報酬**: 3つすべて達成すると **+★3 ボーナス**（`DAILY_BONUS_STARS = 3`）と王冠 `👑` を付与。
- **連続記録＆スタンプカレンダー（`updateStreakState`, `getWeeklyStampCalendar`）**: 連続プレイ日数 `current`・最高記録 `best`・途切れない通算日数 `totalDays`（7日サイクル `STREAK_STAMP_CYCLE = 7`）・王冠数 `crowns`・直近14日分の `dailyLogs` を管理。14日以内の時刻逆行（`MAX_CLOCK_SKEW_DAYS = 14`）は保護し、超過した未来日付破損時は現在日へ自動再アンカー修復する。

### 4.2 ルミーズ24体・3タップ孵化・なでなで絆育成・8種バッジ
- **ルミーズ全24体（`CREATURES`）**: プロシージャルSVG描画の宇宙の生き物24体（レアの虹色ルミ `lumi_rainbow` を含む）。
- **たまご＆3タップ孵化**: 星を5個（`EGG_GOAL = 5`）集めるとたまごが満タンになり、リザルト画面に専用孵化ステージが出現。たまごを3回タップ（「コン！」→「ピキッ！」→「パカッ！」）して孵化させる。
- **重複孵化＆なでなで絆システム（Lv.0〜3）**:
  - 獲得済みルミが再孵化した場合は、重複ボーナスとして絆ポイント **+5pt**（`BOND_DUPLICATE_HATCH_POINTS = 5`）を付与。
  - 図鑑カード・詳細モーダル（タップおよび `22px` 以上・`140ms` 間隔の指なでなで）・ホームのマスコットタップで絆ポイント **+1pt**。
  - **絆レベル閾値（`BOND_LEVEL_THRESHOLDS = [0, 3, 10, 20]`）**: Lv.1（3pt）以上でオーラ＆ハート、Lv.3（20pt）でキラキラ王冠 `👑` が付与される。好きなルミはホームの相棒に設定可能。
- **8種きらきらバッジ（`BADGE_DEFINITIONS`）**:
  - 累計スター（`stars_10`: 10 / `stars_30`: 30 / `stars_100`: 100）
  - 最大連続コンボ（`combo_3`: 3 / `combo_8`: 8）
  - 図鑑収集数（`creatures_1`: 1 / `creatures_8`: 8 / `creatures_24`: 24）
  - 既存実績の遡及解放に対応し、未読バッジは `NEW` 通知＆図鑑からホームへ称号装備可能。

### 4.3 保護者管理（1.4秒長押し）・プレイ時間めやす・おやすみタイム
- **長押しロック解除**: ホーム画面右上およびおやすみ画面右上の `🔒` ボタンを **`1400ms`（1.4秒）長押し**（`HOLD_MS = 1400` / `REST_HOLD_MS = 1400`、円形プログレスリング周長 `145`）すると保護者ダッシュボードが開く。
- **プレイ時間めやす（端末共通：`PLAY_LIMIT_OPTIONS = [0, 10, 15]`）**:
  - `OFF` / `10分` / `15分` から選択。フォアグラウンド表示中かつゲーム/ホーム/図鑑画面中のみ1秒刻みで計測（1ステップ上限 `MAX_PLAY_ELAPSED_STEP_MS = 5000ms`、10秒ごとに保存）。日付変更で自動リセット、時計を過去に戻しても記録を保護する。保護者画面から `+5分延長`・`きょうの記録をリセット` が可能。
  - 制限到達時はホームにソフトガードバナーを表示し新規ゲーム開始を抑止（図鑑閲覧は許可）。
- **おやすみ画面（`overlay-rest`）**: ナイトキャップ姿のルミを2回タップして寝かしつけ（1回目：「なでなで… もうすぐ ねむれるよ 💤」→ 2回目：「すやすや… おやすみ 💤」）て、子どもが納得して気持ちよく終了できる体験を提供する。

### 4.4 画面遷移とモバイル設計基準
```text
[Home画面 (ノンバーバル・4時間帯空テーマ)]
  ├── プロファイル切替バー（🐣 5さい / 🦊 7さい / 🐱 じゆう）
  ├── きょうの 3つの ぼうけんバー（3スロット＋連続日数🔥＋王冠👑）
  ├── 全7ゲームカード（おすすめ1枠＋2列コンパクト＋成長バー/ランク）
  │     └── 各ゲーム ──▶ [Game画面 (Full Canvas)] ──▶ [Resultオーバーレイ]
  │                           ├── (たまご満タン) ──▶ [3タップ孵化ステージ]
  │                           └── (時間到達時)  ──▶ [おやすみ画面 (寝かしつけ)]
  ├── ルミーズ図鑑カード（🥚進捗ゲージ）──▶ [Collection画面 (8バッジ＋24体＋なでなで詳細モーダル)]
  ├── 音ON/OFFボタン（初期無音・全画面同期・視覚トースト）
  └── 保護者ボタン（1.4秒長押しリング）──▶ [ParentDashboardモーダル (時間管理/2行コーチング/7日スタンプ/5大能力レーダー/DDAグラフ)]
```
- **タッチ最小ヒット領域**: `--touch-min: 48px`（モバイル狭小要素でも **44×44px 以上** を厳守）。
- **Safe Area・Viewport**: `viewport-fit=cover` ＆ 4辺の `env(safe-area-inset-*)` トークン適用、`100vh` / `100dvh` フォールバック併記。
- **Canvas高DPI対応**: `window.devicePixelRatio`（上限 2〜3倍）スケーリング、`touch-action: none`、`overscroll-behavior: none`。

---

## 5. ディレクトリ構成

```text
play-and-grow/
├── index.html
├── manifest.json
├── sw.js
├── SPEC.md
├── README.md
├── assets/
│   ├── icon.svg
│   ├── icon-180.png
│   ├── icon-192.png
│   ├── icon-512.png
│   └── icon-maskable-512.png
├── css/
│   ├── tokens.css
│   └── style.css
├── js/
│   ├── main.js
│   ├── core/
│   │   ├── dda.js
│   │   ├── storage.js
│   │   ├── gameLoop.js
│   │   ├── particles.js
│   │   ├── lumiRenderer.js
│   │   └── creatures.js
│   ├── audio/
│   │   └── synth.js
│   ├── games/
│   │   ├── starStepLogic.js / starStep.js
│   │   ├── spinGateLogic.js / spinGate.js
│   │   ├── orbitCatchLogic.js / orbitCatch.js
│   │   ├── glyphData.js
│   │   ├── traceLogic.js / traceRhythm.js
│   │   ├── readHopLogic.js / readHop.js
│   │   └── numBeamLogic.js / numBeam.js
│   └── ui/
│       ├── homeView.js
│       ├── collectionView.js
│       ├── parentDashboard.js
│       └── visualFeedback.js
└── tests/
    ├── pureHarness.mjs
    ├── pureSuites.mjs
    ├── runner.html
    ├── coaching.suite.mjs / coaching.test.mjs
    ├── dda.suite.mjs / dda.test.mjs
    ├── homeSky.suite.mjs / homeSky.test.mjs
    ├── lumiRenderer.suite.mjs / lumiRenderer.test.mjs
    ├── numBeam.suite.mjs / numBeam.test.mjs
    ├── orbitCatch.suite.mjs / orbitCatch.test.mjs
    ├── particles.suite.mjs / particles.test.mjs
    ├── readHop.suite.mjs / readHop.test.mjs
    ├── spinGate.suite.mjs / spinGate.test.mjs
    ├── starStep.suite.mjs / starStep.test.mjs
    ├── storage.suite.mjs / storage.test.mjs
    ├── traceLogic.suite.mjs / traceLogic.test.mjs
    ├── lifecycle.test.mjs
    ├── onboarding.test.mjs
    ├── pwa.test.mjs
    ├── resilience.test.mjs
    ├── runnerSync.test.mjs
    └── synth.test.mjs
```

---

## 6. データ永続化（localStorage schema v5）と PWA 仕様

### 6.1 永続化構造（`STORAGE_KEY = "lumihop_save_v1"` / `CURRENT_SCHEMA_VERSION = 5`）
v0〜v5 セーブデータからの後方互換自動マイグレーション（`migrateSaveData`）と、制限環境（Safari プライベート等）でのメモリフォールバック、容量逼迫（QuotaExceeded）時の段階的コンパクション（`dailyLogs`・`history` 縮退）を備える。
- `version`: `5`
- `activeProfileId`: `'chick' | 'fox' | 'cat'`
- `muted`: `boolean`（既定 `true`）
- `playLimitMinutes`: `0 | 10 | 15`（端末共通・既定 `0`）
- `playTime`: `{ dateKey, elapsedMs, extraMinutesToday }`（端末共通）
- `profiles[id]`:
  - `id`: プロファイルID
  - `stars`: 累計獲得スター
  - `eggProgress`: たまご孵化ゲージ（`0..4`、5で孵化）
  - `creatures`: 獲得済みルミID配列（最大24体）
  - `creatureBonds`: `{ [creatureId]: number }`（絆ポイント）
  - `favoriteCreatureId`: `string | null`（ホームの相棒ID）
  - `badges`: `{ unlocked: string[], newIds: string[], equippedId: string | null }`
  - `games[gameId]`（全7種）: `{ skill, plays, hits, misses, streak, missStreak, avgReactionMs, bestCombo, history: [{ ts, skill, accuracy }] }`（最大24点保持）
  - `daily`: `{ dateKey, missions: [{ id, gameId, category, type, target, progress, completed, label }], bonusClaimed }`
  - `streak`: `{ current, best, totalDays, lastPlayDate, crowns, recentDates, dailyLogs }`（直近14日保持）

### 6.2 PWA 仕様（`manifest.json` & `sw.js`）
- **`manifest.json`**:
  - `id: "./"`, `scope: "./"`, `start_url: "./index.html"`, `lang: "ja"`
  - `display: "standalone"`, `orientation: "portrait"`
  - `background_color: "#dff2ff"`, `theme_color: "#dff2ff"`
  - アイコン4種：`assets/icon.svg`（any）, `assets/icon-192.png`（any）, `assets/icon-512.png`（any）, `assets/icon-maskable-512.png`（maskable）— `any` と `maskable` を厳密分離。`index.html` には `assets/icon-180.png`（`apple-touch-icon`）を指定。
- **`sw.js`（`CACHE_NAME = "lumihop-cache-v22"`）**:
  - `PRECACHE_URLS` で全本番アセット（HTML / JSON / CSS / JS / 画像）をプリキャッシュし、`addAll` 完了後に `skipWaiting()`、activate時に旧キャッシュを削除して `clients.claim()`。
  - **ナビゲーション（HTML）**: `1200ms` タイムアウト付き Network-First ＋ キャッシュフォールバック（Lie-Fi耐性）。
  - **静的アセット（JS/CSS/画像/JSON）**: Cache-First ＋ バックグラウンド再検証 SWR（`1500ms` タイムアウト）。キャッシュミスかつオフライン時は HTML を誤返却せず `504` を返す。
  - **厳格なレスポンス検証（`isValidAssetResponse`）**: `status === 200` かつ拡張子に対応する正しい MIME タイプのみ許可し、5xx 素通しやキャプティブポータル HTML 汚染を防止。
  - **安全アップデート（`js/main.js`）**: `register("./sw.js", { updateViaCache: "none" })`、復帰時更新チェック30分スロットル、`controllerchange` によるリロードはホーム画面かつ全オーバーレイ閉鎖時まで安全に延期する。
