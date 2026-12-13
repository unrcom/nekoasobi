/**
 * 獲物の世界の型（v0.1。FR1.1・FR1.2）。
 * - 獲物は一体ずつ「エージェント」になり、自分の種類（kind）と、その種類の動きの部品が持つ状態を持つ
 * - 動きの部品（Behavior）は状態の切り替え（隠れている・動いている・捕まって止まっている・逃げている）を中で行う
 * - 獲物の種類は 1 つの定義（PreyKind。データ）で表し、一覧は src/prey/kinds/index.ts の 1 か所にまとめる
 *
 * 世界は UI スレッド（reanimated の useFrameCallback）で進めるので、動きの部品と描き方の関数は
 * すべて 'worklet' にする。
 */
import type { SkCanvas, SkPaint } from '@shopify/react-native-skia';
import type { AudioSource } from 'expo-audio';
// U1 の写しの 1 段の型。実行のときには読まない（import type だけ。NFR8.4）
import type { PlayStep } from '../settings/types';

export type Vec = { x: number; y: number };
export type Field = { width: number; height: number };
export type Rand = () => number;

/**
 * 見えている広さ（BR4.5）。画面に見えている世界の範囲。世界が毎コマ決め、動きの「出る」「進める」に渡す。
 * 飽きてきたときの大きさの倍率が 1 なら世界の広さそのもの。1 より大きければ、画面の中心を真ん中に、幅・高さを倍率で割った四角。
 */
export type VisibleRect = { left: number; top: number; width: number; height: number };

/** 鳴らす音の合図。種類（kind）の定義の sounds にある名前（cue）で鳴らす。 */
export type SoundCue = { kind: string; cue: string };

/** 獲物を 1 匹作るときに渡すもの。 */
export type CreateContext = {
  field: Field;
  isTablet: boolean;
  /** 大きさの倍率（定義の size から、タブレットかスマートフォンかで選んだ値） */
  scale: number;
  now: number;
  rand: Rand;
  /**
   * 警告の受け渡しの入れ物（N2）。世界が獲物を作るときは、その世界の world.warned.notes と同じ参照。止まった形を作るときは null。
   * 動きの単体のテストなどで省略されたら、null と同じに読む。applyModifiers は、部品の own を作るときにも、同じ CreateContext を渡す
   */
  notes?: NoteSlots | null;
};

/**
 * U2 から頼まれた警告の受け渡しの入れ物（N1・D4）。1 世界に 1 つ、createWorld が作る。
 * 動きの中（UI スレッド）で noteOnce が書き、操作の終わりに drainNotes が端末のログへ出す。配列は作るときに埋め、長さを変えない
 */
export type NoteSlots = {
  /** code ごとの「出した」印（ビット）。長さ 2 */
  seen: number[];
  /** まだ出していない記録の数 */
  count: number;
  /** 記録した code。長さ 64 */
  codes: number[];
  /** code ごとに受け取った値。長さ 64 */
  got: number[];
};

/**
 * 世界ごとの警告の「1 回だけ」の印と、警告の受け渡しの入れ物（D4・SD3）。
 * boundTo は、動きの状態へ入れ直し（bindNotes）をした入れ物への参照。notes と同じ物なら入れ直し済み（D11・GR13：数でなく参照で覚える）
 */
export type Warned = {
  background: boolean;
  size: boolean;
  bored: boolean;
  input: boolean;
  /**
   * U2（獲物の順番）が足した警告の印。どれも省略できる形にして、文字どおりに書いた今の試験の世界（印を持たない）を壊さない（NFR5.2）。
   * skipped＝使えない段を飛ばした（BR1.12）／noPool＝入れ物のない種類を頼まれた（BR2.3）／capped＝匹数を 5 に収めた（NFR1.5）／noLeave＝去る動きのない種類（BR3.4）
   */
  skipped?: boolean;
  noPool?: boolean;
  capped?: boolean;
  noLeave?: boolean;
  notes: NoteSlots;
  boundTo: NoteSlots | null;
};

/**
 * 1 回進めた結果。cue は鳴らす音の合図（なければ null）。
 * done は「出きった」（体のどこも画面に見えなくなった）。世界は、これを受けて待ちに戻す（BR1.2）。
 */
export type StepResult = { cue: string | null; done: boolean };

/**
 * 動きの部品。S はその部品が 1 匹ごとに持つ状態。すべて 'worklet' で書く。
 * 合図（cue）は、定義の sounds にある音の名前。鳴らさないときは null。
 */
export type Behavior<S> = {
  /** 画面の外で待っている形の状態を返す。出る時刻は世界が決める（BR1.4） */
  create(ctx: CreateContext): S;
  /**
   * 出る時刻になったコマで、画面の外から入り始める（世界が呼ぶ。そのコマは進めない。BR1.6）。
   * bodySize（体の大きさ。BR3.1）と visible（見えている広さ。BR4.5）は、世界が呼ぶたびに渡す。
   * 渡されなければ（動きだけを単体で呼ぶとき）、作ったときの体の大きさを使い、見えている広さは使わない
   */
  appear(state: S, field: Field, now: number, rand: Rand, bodySize?: number, visible?: VisibleRect): void;
  /**
   * dt 秒進める。出ている間だけ呼ばれる。bodySize・visible は appear と同じ。
   * dt には、速さの倍率・飽きてきたときの速さ・触ったあとの倍率が掛かっている（BR4.1）。timeScale はその掛けた合計（なければ 1）。
   * 実際の時刻（now）で数える長さは変えない（BR4.2）が、小鳥の 1 回の跳ねだけは timeScale で速くする（BR4.3）
   */
  step(state: S, field: Field, now: number, dt: number, rand: Rand, bodySize?: number, visible?: VisibleRect, timeScale?: number): StepResult;
  /** 当たり範囲の中に触れられた（「捕まえた」で止まってから逃げる） */
  startle(state: S, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number): string | null;
  /**
   * U2：順番の時間切れで、世界から「去れ」と頼まれた（BR3.4。出ている獲物にだけ呼ぶ）。その種類にすでにある「出ていく」「逃げる」の動きに入り、
   * 音の合図（なければ null）を返す。なくてもよい（世界は、持たない動きを飛ばして落ちない）。7 種類はすべて持つ（BR3.4。試験で守る）。
   * 部品（peek・dash）は、自分の状態を持つので、これを自分で作りかえる。それ以外の部品は、内側へそのまま通す（modifiers.ts の追加の働き）
   */
  leave?(state: S, field: Field, now: number, rand: Rand, bodySize?: number): string | null;
  /** 当たっていない所に触れられた（近くの指に気づいて逃げる獲物のため。なくてもよい） */
  react?(state: S, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number): string | null;
  /** 体のどこかが画面の中に見えているか */
  isOnScreen(state: S, field: Field): boolean;
  /** 描くか（隠れているものは描かず、触っても当たらない） */
  isVisible(state: S): boolean;
  /**
   * 今触れる所（BR5.1）：点の並びと、その点からの半径（大きさの倍率を掛けたあと。BR3.2）。見えている所だけを入れ、隠れていれば点は空。
   * 世界は、当たりをこれだけで決める（種類で分けない）
   */
  touchArea(state: S, bodySize?: number): TouchArea;
  /**
   * 点から体までのいちばん近い距離（隠れているときは Infinity）。touchArea の元で、動きの側のテストが使う。
   * 世界は使わない（touchArea を使う）
   */
  distanceTo(state: S, p: Vec): number;
  /** 当たる範囲の半径。bodySize を渡すと、その大きさで返す（大きさの倍率を掛けたあと。BR3.2）。touchArea の元。世界は使わない */
  hitRadius(state: S, bodySize?: number): number;
  /**
   * 毎フレーム、step の前に、いちばん新しい指の位置を知らせる（指の方を見る獲物のため。なくてもよい）。
   * まだ一度も触られていないときは pointer が null。
   */
  watch?(state: S, pointer: Pointer | null, now: number): void;
};

/** いちばん新しい指の位置と、その時刻（触った・動かした）。 */
export type Pointer = { x: number; y: number; at: number };

/** 獲物の今触れる所（BR5.1）。points が空なら、今は触れない。 */
export type TouchArea = { points: Vec[]; radius: number };

/**
 * 描くときに渡すもの。筆（paint）はフレームごとに作り、獲物どうしで使い回す。
 * touchedAt は、その獲物が当たったいちばん新しい時刻（まだなら null。BR5.3）、bodySize は体の大きさ（BR3.1）。
 */
export type DrawContext = {
  color: string;
  outline: string | null;
  now: number;
  stroke: SkPaint;
  fill: SkPaint;
  /** 体と反対の色（暗い背景で #111111、明るい背景で #F5F5F5。BR7.7）。使わない描き方は読まない */
  contrast: string;
  touchedAt: number | null;
  bodySize: number;
};

/** 獲物 1 匹を Skia で描く関数（'worklet'）。 */
export type Render<S> = (canvas: SkCanvas, state: S, ctx: DrawContext) => void;

/** 1 つの音。sources が 2 つ以上なら順番に鳴らす（ネズミの「テ」「ケ」）。 */
export type PreySound = { sources: AudioSource[]; minGapMs: number };

/** 色の番号。数は遊び画面の色（kinds/palette.ts の toyPalette の toys）の何番目か、'mouse' はネズミの色。 */
export type PreyColor = number | 'mouse' | 'bird';

/** 止まった形を作る働き（D3・BR6.6）。体の大きさと広さを受け取り、ふだんの動きの状態を返す。体がまるごと世界の真ん中あたりに見え、右を向いた形。notes は持たない */
export type PreyStillPose<S> = (args: { bodySize: number; field: Field }) => S;

/** 種類に付ける動きの部品 1 つ（BR7.4）。どの部品を何番目にかぶせるかと、その種類での部品の数。U1 の 5 種類の並びは空 */
export type ModifierUse = { id: string; params: Record<string, unknown> };

/**
 * 動きの約束に、部品のための追加の働きを足してよい形（BR7.5）。追加の働きは、どれも 1 つ目に、その動きの状態を受け取る。
 * 部品が作りかえない追加の働きは、applyModifiers が state.inner を渡して内側へ通す
 */
export type BehaviorWithExtras<S = unknown> = Behavior<S> & { [extra: string]: unknown };

/**
 * 部品をかぶせた動きの、1 匹の状態（entities.md の ModifiedState）。入れ子で、いちばん中は、かぶせる前の動きの状態。
 * own は、その部品だけの状態（中身は部品が決める）
 */
export type ModifiedState = { modifierId: string; inner: unknown; own: unknown };

/**
 * どの動きにもかぶせられる動きの部品（entities.md の MotionModifier）。形（受け取るもの・返すもの）は U1 が決め、
 * 中身（peek・dash）は U2 が足す。
 * - wrap：1 つ内側の動きと、部品の数（ModifierUse の params）を受け取り、かぶせた動き（状態は ModifiedState）を返す
 * - requires：内側の動きに求める追加の働きの名前（なければ空）。足りなければ、種類の定義を作るときにまちがいになる
 * - timeOffset：自分の状態（own）と今の時刻を受け取り、中の時計が遅れている長さ（ミリ秒）を返す。なければ 0。包んだ描き方が使う（BR7.5）
 */
export type MotionModifier = {
  id: string;
  wrap(inner: BehaviorWithExtras, params: Record<string, unknown>): BehaviorWithExtras<ModifiedState>;
  requires: readonly string[];
  timeOffset?(own: unknown, now: number): number;
  /** U2：部品の数（ModifierUse の params）のまちがいを、まとめて返す（なければ空）。種類の定義を作るときに確かめる（NFR11.3） */
  validate?(params: Record<string, unknown>): string[];
};

/**
 * 獲物の種類の定義（データ）。FR1.2
 * motion は、baseMotion に modifiers をかぶせたもの（U1 の 5 種類は空なので同じ）。世界は motion・render だけを使う（BR7.4）。
 * baseMotion・baseRender は、かぶせる前のふだんの動き・描き方（見本の base と止まった絵で使う。BR6.5・BR6.6）
 */
export type PreyKind<S = unknown> = {
  id: string;
  /** 設定の画面に出す名前（BR8.2） */
  name: string;
  motion: Behavior<S>;
  /** motion と同じ物。今のテスト・呼び出しのために残している（世界は motion を使う） */
  behavior: Behavior<S>;
  render: Render<S>;
  baseMotion: Behavior<S>;
  baseRender: Render<S>;
  modifiers: readonly ModifierUse[];
  stillPose: PreyStillPose<S>;
  /** 合図の名前 → 音。主な音（`mainCue`）の `sources` は、初めの音（`defaultSoundId`）のもの。実際に鳴らす音は、選び（`PreySetup.soundId`）で替わる（0.4.0 U10） */
  sounds: Record<string, PreySound>;
  /**
   * 0.4.0 U10：選べる音の枠。`sounds` の音の名前のうち、「主な音」（BR2.1）。ネズミ step・小鳥 hop・ボール bounce・けだま／紐／しっぽ／猫じゃらし move。
   * 小鳥のもう 1 つ（flap）は選べず、定義の音のまま。種類の定義を作るとき、`sounds` にある名前かを確かめる（`definePreyKind`）
   */
  mainCue: string;
  /** 0.4.0 U10：初めの音の id（BR2.2。用意した音の一覧 `src/prey/sounds.ts` の id）。`CatalogKind`（設定の部品が読む）を満たす */
  defaultSoundId: string;
  /** 大きさの倍率（タブレット・スマートフォン） */
  size: { tablet: number; phone: number };
  color: PreyColor;
  /** 初めの数・間・ばらつき（BR8.1）。出し方に数でない値が来たときの置きかえ先（BR2.4）と、画面（U3・U8）の初めの値 */
  defaultCount: number;
  defaultIntervalSec: number;
  defaultSpreadSec: number;
};

/** 獲物の出ている・待っている（世界が持つのはこの 2 つだけ。出ている間の細かい状態は動きの部品が持つ） */
export type AgentPhase = 'waiting' | 'out';

/**
 * 獲物 1 匹。state の中身は種類の動きの部品が決める（entities.md の motionState）。
 * waiting の間は nextAppearAt に出る時刻があり、out の間は null。
 */
export type Agent = {
  id: number;
  kind: string;
  state: unknown;
  phase: AgentPhase;
  nextAppearAt: number | null;
  /** 「間」と「ばらつき」（秒。世界を作るときに収めた値。BR2.2） */
  intervalSec: number;
  spreadSec: number;
  /** 種類の基準の大きさ（タブレットかスマートフォンかで選んだ値） */
  baseSize: number;
  /** 大きさ・速さの倍率（収めた値。使うのは点 4。BR3.1・BR4.1） */
  sizeScale: number;
  speedScale: number;
  /** 当たったいちばん新しい時刻。まだ触られていないとき null（N6） */
  lastTouchedAt: number | null;
  /**
   * U2：順番の時間切れで「去らせる」と頼まれた印（BR2.4・BR2.5）。省略されたら false。出きったとき、印があれば出る予定を付けずに待ちに戻す。
   * 次に段を始めるとき（activateStep）に外す
   */
  leaveRequested?: boolean;
};

/** 種類ごとの出し方（FR5.1〜FR5.6）。世界を作るときに渡す。範囲の外の値は、世界が収める（BR2.1〜BR2.5） */
export type PreySpawnSpec = {
  kindId: string;
  count: number;
  intervalSec: number;
  spreadSec: number;
  sizeScale: number;
  speedScale: number;
};

/** 動きの選び方。full はふつうの動き、base は部品をかぶせる前の動き（BR6.5） */
export type MotionVariant = 'full' | 'base';

/** 見本の指定（BR6.4・BR6.5）。使うのは点 6（Step 17） */
export type PreviewSpec = { boxWidth: number; boxHeight: number; motionVariant: MotionVariant };

/** ネコが当てた場所に広がる波紋。 */
export type Ripple = { x: number; y: number; start: number; color: PreyColor };

/** 遊び画面のすべての獲物と波紋。 */
export type World = {
  agents: Agent[];
  ripples: Ripple[];
  /** 前のフレームの時刻 */
  lastNow: number;
  /** いちばん新しい指の位置（指の方を見る獲物のため。まだ触られていなければ null） */
  pointer: Pointer | null;
  /**
   * ネコが「映っている」だけ（見ていない）の状態が続いたときの、速さ・動く幅の倍率
   * （FR6.1。既定は 1＝倍率なし）。呼び出し側（PlayField.tsx）が、カメラの見分け結果に
   * 応じて UI スレッドの World の値を直接書き換える。worklet（stepWorld・獲物の動きの部品）
   * はこの値をそのまま読むだけで、カメラ・見分けには依存しない
   */
  boredMultiplier: BoredMultiplier;
  /**
   * 触ってから、逃げる速さ（紐・しっぽの移動速度）を 1.5 倍にする期限（ミリ秒。FR6.3）。
   * この時刻を過ぎていなければ速さ 1.5 倍。カメラは使わない（touchWorld が now + 3 秒を設定する）
   */
  touchBoostUntil: number;
  /**
   * 世界の広さ（BR6.4）。遊びの世界は、毎コマ呼ぶ側が渡した広さを書く。見本の世界は、作るときに決めた広さ（短い辺 320 点）を持ち、
   * 毎コマ渡された広さは使わない。見本の四角が使えない値のときだけ、動かない見本の世界として 0 × 0（D6）。
   * 今のテストが World を文字どおりに書くので、省略できる形にしている（省略されたら、渡された広さを使う遊びの世界と同じ）
   */
  field?: Field;
  /** 見本の世界か（BR6.1〜BR6.3）。作ったあとは変えない。省略されたら false */
  previewMode?: boolean;
  /** 見本の縮める割合 ＝ 見本の四角の短い辺 ÷ 320（BR6.4）。遊びの世界は 1。省略されたら 1 */
  previewScale?: number;
  /** 動きの選び方（BR6.5）。遊びの世界はいつも full。作ったあとは変えない。省略されたら full */
  motionVariant?: MotionVariant;
  /**
   * 警告の印と受け渡しの入れ物（D4）。createWorld が作る。今のテストが World を文字どおりに書くので、省略できる形にしている
   * （省略された世界は、最初に使うときに作る）
   */
  warned?: Warned;
  /**
   * U2：いまの段で、最初の 1 匹が出たコマの時刻（BR2.6）。空（null）は「まだ出ていない」。順番の世界（createSequenceWorld）だけが null で始め、
   * 段を始めるたびに null に戻す。省略（undefined）された世界（今の出し方・見本・文字どおりに書いた試験の世界）では、書かない・使わない
   */
  firstShownAt?: number | null;
  /** U2：獲物の入れ物を作った種類の id の並び（BR2.1・BR2.7）。作るときに 1 回だけ決める。順番の世界だけが持つ */
  pooledKinds?: readonly string[];
  /** U2：写しの段の並び（作るときの写し。BR4.2）。世界の中に持つ（共有の値の閉じ込みに置かない。TD3）。順番の世界だけが持つ */
  sequenceSteps?: readonly PlayStep[];
  /** U2：順番の状態（BR1.2）。stepFrame が、順番の決めの答えで置き換える（その場では書きかえない。TD3）。順番の世界だけが持つ */
  sequenceCursor?: SequenceCursor;
  /** U2：世界が順番の決めに見せる様子（BR2.7）。毎コマ、同じ物を書きかえて渡す（毎コマ作り直さない。NFR1.3）。順番の世界だけが持つ */
  sequenceView?: SequenceView;
};

/** 順番の状態の局面（entities.md の SequenceCursor）。idle＝まだ段を始めていない／starting＝最初の 1 匹を待つ／counting＝見せる時間を数える／draining＝去るのを待つ */
export type SequencePhase = 'idle' | 'starting' | 'counting' | 'draining';

/** 順番の「いま」（遊び 1 回に 1 つ。保存しない）。順番の決め（decideSequence）が、新しい物で置き換える。deadlineAt は counting のときだけ数 */
export type SequenceCursor = { position: number; phase: SequencePhase; deadlineAt: number | null };

/** 世界が順番の決めに見せる、いまの様子（BR2.7）。firstShownAt は空なら「まだ出ていない」 */
export type SequenceView = { firstShownAt: number | null; outCount: number; pooledKinds: readonly string[] };

/** 順番の決めが世界へ出す頼み（BR1.3・BR1.6）。activate＝その段を始める／leave＝その種類を去らせる。頼みなしは null */
export type SequenceRequest = { type: 'activate'; step: PlayStep } | { type: 'leave'; kindId: string };

/** 順番の決めの答え：新しい状態（変わらないときは渡された物と同じ物）・頼み（なければ null）・飛ばした段の数（BR1.12。警告は呼ぶ側が出す） */
export type SequenceDecision = { state: SequenceCursor; request: SequenceRequest | null; skipped: number };

/** 速さ・動く幅の倍率（FR6.1）。倍率なしのときは speed=1, size=1。 */
export type BoredMultiplier = { speed: number; size: number };

/** 倍率なし（FR6.1 が働いていないときの既定値）。 */
export const NO_BORED_MULTIPLIER: BoredMultiplier = Object.freeze({ speed: 1, size: 1 });

/**
 * 触ったときの結果。hit は当たり範囲の中のものがあったか（「捕まえた」の音を鳴らす）。
 * hitKinds は、当たった獲物の種類（kind）を、当たった数だけ並べたもの（FR5.3：種類ごとの
 * ヒット数を残す。1 回のタッチで複数匹に当たったら、それぞれの種類が入る）。
 */
export type TouchResult = { hit: boolean; cues: SoundCue[]; hitKinds: string[] };
