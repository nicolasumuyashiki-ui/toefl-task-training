# CLAUDE.md

This file provides guidance to Claude Code when working with code in this repository.

## プロジェクト概要
TOEFL iBT タスク別トレーニング — 全タスク対応の自主練習教材プラットフォーム。
GitHub Pages でデプロイ: nicolasumuyashiki-ui/toefl-task-training

## ファイル構造
```
reading/ctw/practice-{N}-set-{1,2}.html    — Complete the Words（1セット1ファイル）
reading/rdl/practice-{N}.html              — Read in Daily Life
reading/academic/practice-{N}.html         — Read an Academic Passage
listening/lcr/practice-{N}.html            — Listen and Choose a Response
listening/conv/practice-{N}.html           — Listen to a Conversation
listening/announce/practice-{N}.html       — Listen to an Announcement
listening/talk/practice-{N}.html           — Listen to an Academic Talk
writing/sentence/practice-{N}.html         — Build a Sentence
writing/email/practice-{N}.html            — Write an Email
writing/discussion/practice-{N}.html       — Academic Discussion
speaking/lr/practice-{N}.html              — Listen and Repeat
speaking/ti/practice-{N}.html              — Take an Interview
```
- 解答ページ: `practice-{N}-answers.html`（同ディレクトリ）
- Speakingの攻略コツ: `practice-{N}-tips.html`

## 問題ファイルの規則
- 各HTMLは自己完結型（CSS・JSはインライン、音声はbase64）
- 全ページで `js/auth.js` を読み込み、未ログインならindex.htmlにリダイレクト
- パスは階層に注意: reading/ctw/ からは `../../js/auth.js`

## 各Practice内の問題数
| タスク | 問題数/Practice | 備考 |
|--------|----------------|------|
| CTW | 2セット×10 blanks | **v3.5.2（公式逆解析準拠）**: 削り方は全モジュール **floor(n/2) 固定**（表示=先頭 n//2 文字・手調整禁止）。**厳密交互**（20語 target の奇数位置=空所＝空所は絶対に隣接しない→文脈で一意）。**機能語・短語も空所OK**（len≥2 のみ・the/a も可）。難化は**語彙のみ**（Set 1=Module 1/B1-B2、Set 2=Module 2 HARDER/B2-C1、show% は両方 ~46%）。specialist 語は空所にしない。詳細は `.claude/commands/new-ctw.md` |
| RDL | 2パッセージ×計4〜6問 | パッセージあたり 2〜3問。ETS は per-task 件数を固定していないので、4〜6問の幅で OK |
| Academic Passage | 2パッセージ×5問 = 計10問 | 後半パッセージ（Q6-Q10）が Harder Module（プロジェクト内の擬似 Harder 慣習）。制限時間 25 分 |
| LCR | 8問 | Q1-2:B1, Q3-5:B1-B2, Q6-8:B2 |
| Conversation | 2会話×2問 | |
| Announcement | 2題×2問 | |
| Academic Talk | 2題×4問 = 計8問 | 1 talk あたり4問（ETS 仕様）。後半1題が Harder Module（プロジェクト内の擬似 Harder 慣習） |
| Build a Sentence | 10問 | 約7分制限、各1点（ETS 2026 仕様） |
| Write an Email | 1問 | 7分制限 |
| Academic Discussion | 1問 | 10分制限 |
| Listen & Repeat | 7文 | 段階的に長くなる |
| Take an Interview | 4問 | 段階的に深くなる |

**各タスク Practice 1〜20（計 240）**。回数を増やすときに直す場所: 技能メニュー4枚（ボタン・見出し・`TASKS.length * 20`・
`i <= 20`・`/ 20`）、`menu.html`（`PER_TASK` `GOALS` `totalAll`）、`my-score.html`（`p <= 20`）、LP 2枚の「20セット」「240セット」。

### Listen and Repeat の画像（公式の見せ方に合わせる）
画像全体は白黒で表示し、**流れている文が指す部分だけをカラー＋形に沿った太い枠**で示す。枠は文の再生開始から復唱の時間が
終わるまで出す（`speaking/lr/practice-N.html` の `highlightPaths`＝1024×1024 座標の輪郭、`setHighlight(q)`）。
7文それぞれの対象が、重ならず大きく1枚に描かれた画像を使うこと。絵の中に文字を入れない。

### 新しい回を作るときの重複防止
- `docs/topic-history.md` と全タスクを照合し、同じ回の中でも場面・人名・数字を使い回さない。人名・地名は他の回とも重ねない。
- Listen and Repeat の1文目を「Welcome to 〜」で始めない（P1〜10 で多用済み）。
- 正解の並び（例 BDAC / CADB）が回をまたいで同じにならないようにする。挿入問題の正解位置も回ごとに変える。

### 難易度の方針（新しい回はすべてこれに合わせる）
**ETS の無料公式練習問題は本番よりやさしいので「下限」とみなし、それより難しく作る**（本番 Module 2 上位・Band 5〜6 向け）。
- 英文の目安（学年レベル＝Flesch-Kincaid / 使用頻度の低い語の割合）: CTW 12〜16.5・11%以上 / 14.5〜19.5・17%以上、RDL 105〜150語・7〜15、
  Academic 200〜220語・11〜15・14%以上 / 14〜18.5・18%以上、Conversation 130〜168語・4〜8、Announcement 80〜106語・9〜13、
  Talk 225〜262語・9.5〜13 / 12〜16.5、Listen & Repeat 5〜22語・平均5以上、Interview 平均5.5以上。
- 設問: 1文を見つければ答えられる問題は少数にし、推論・発言や文の役割・2つ以上の条件の組み合わせを中心にする。
- 誤答: 4つとも本文を知らない人にはもっともらしく見えること。2つ以上は本文の語や内容をずらして作る。正解だけが長い・慎重・一般的にならないようにする。
- 仕上げに、本文を見ずに選択肢だけで解く確認（当てられる問題は作り直し）と、作成者とは別の担当による解答照合を行う。
- LCR は Practice 11 以降 B1-B2 を2問、B2 以上を6問とし、誤答のうち2つ以上を同じ話題にする（音の似た語だけのひっかけは1問に1つまで）。

## 問題を改修するときは旧版アーカイブ必須（再発防止・最重要・2026-07-12 制定）
**既存 practice の問題文・正解を書き換えると、それ以前の受講記録（サーバに残る回答）が現行ページ上で
意味を失い「復習できない」状態になる**（CTW 全面リビルド #125 で実際に発生 → 面談クレームの主因の一つ）。
既存問題の内容（問題文・選択肢・正解・空所）を変更する場合は、**同じコミットで必ず**:
1. 改修前のファイル一式を `<section>/<task>/legacy/`（2世代目以降は `legacy-YYYYMMDD/`）へ退避する。
   参照実装: `reading/ctw/legacy/`（パスを1階層深く書き換え・保存キーを `ctwL_*` 等に隔離・
   `Api.saveAnswers`/`Auth.completeSet` を除去した**復習専用モード**・旧版バナー＋「▶ 復習する」ボタン・
   サーバに残る当時の回答を旧版ページ上へ復元表示・`?fromAdmin=1` 対応）。
2. 改修時刻の era 境界を `js/student-history.js` と `js/admin-answer-overlay.js` に追加し、
   境界より古い attempt は現行ページへ復元せず旧版アーカイブへ誘導する（CTW_REBUILD_ISO と同じ方式）。
3. 誤字修正など**回答の意味が変わらない軽微修正はアーカイブ不要**（例: #108 の文法修正）。判断に迷ったら退避する。
4. **問題文（prompt・会話文・設問文）だけを改訂し、`answer`/`blanks`（＝生徒が入力・選択する対象）を
   1文字も変えない場合は、旧版アーカイブも当時版の出し分けも一切不要**（2026-07-25 方針確定）。
   練習ページと解答ページの両方を**そのまま新しい問題文に差し替える**。改訂前に取り組んだ生徒が「回答を見る」を
   開いても、**現行の問題文**が表示される状態にすること。正誤・スコアは入力対象が不変なのでそのまま有効。
   - **当時の問題文を出し分けてはいけない**。以前 #165 で導入した `PROMPT_REV` / `?rev=legacy` による
     「当時の問題文で見返す／解き直す」導線は、復習が著しくやりにくくなるため**廃止した**（#194 以降）。
   - 旧 prompt を記録として残したい場合のみ、データに `promptLegacy` を置いてよい。**画面には出さない**。
   - **サーバ ANSWERS / `training_score_*` には一切書き込まない**（表示の差し替えのみ）。
   `answer`/`blanks` を変える場合は 1〜2 の CTW 方式（旧版アーカイブ＋era境界）が必須。
※ Email/Discussion のプロンプトは 2026-07-12 時点で開設以来無改修（機械 diff で確認済み）。
  Writing の過去提出文は問題改修の有無に関わらずサーバに全文残り、パネル＋提出文復元で常に閲覧可能。
  **ただし Academic Discussion は 2026-10-23 の修正まで、有料会員の提出が1件もサーバに保存されていなかった**
  （下記「保存呼び出しの未定義変数」参照）。それ以前の Discussion 提出文は `ANSWERS` に存在しない。

## 共有JSのキャッシュバスティング（再発防止・最重要）
GitHub Pages は静的配信で、ブラウザは `js/*.js` を**数日キャッシュ**する。保存POST化・履歴復元・ベスト表示
などの**挙動修正をマージしても、お客様のブラウザが古いJSを掴んでいると新コードが走らない**（「日頃のPCで変化なし」
の主因。Pages 再ビルドは数分で終わるので半日後の不具合は再ビルド遅延では説明できない＝ブラウザキャッシュが原因）。
- 全 HTML の共有JS `<script src="…js/NAME.js">` には `?v=YYYYMMDD` を付ける（例 `js/auth.js?v=20260624`）。
- **共有CSS `<link href="…css/NAME.css">` にも同じ `?v=` を付ける**（2026-12 のデザイン刷新で追加）。`css/` を変更した時も版上げが必須で、
  `tools/bump-cache-version.py` が js と css の両方の `?v=` を更新し、CI も `css/` の変更を検知する。
- **`js/` 配下を変更したら必ず** `python3 tools/bump-cache-version.py <YYYYMMDD>` を実行してバージョンを上げ、
  同じコミットに含める。これで全クライアントが新コードを1回だけ再取得する。
- 動的ロード（`auth.js→api.js`、`progress.js→api.js`、`admin-answer-overlay.js`/`student-history.js`）は
  ローダ側の正規表現が `$1` で**自分のバージョンを引き継ぐ**ので、静的タグだけ bump すれば全体に伝播する。
- お客様には初回のみ強制再読み込み（Ctrl+Shift+R / スマホはタブを閉じて開き直す）も案内する。

### 版番号は「単調増加」が絶対条件（2026-07-25 事故・再発防止）
`js/version-guard.js` は自動更新の判定に版番号を使うため、**一度でも番号を下げると、下げる前の版を
掴んだ端末が更新不能のまま取り残される**。実際 2026-07-19〜07-22 に実日付を超える未来日
（最大 `20260810`）が7回連続で配布され、その後 `20260723` へ巻き戻された。
- **`version.json` の `build` と全 HTML の `?v=` は常に同じ値**にする（ずれている間は全端末がリロードを繰り返す）。
- **新しい版は必ず過去最大より大きい値**にする。事故で `20260810` まで配布済みのため、**以後は `20260811` 以上のみ有効**
  （実日付より進んでいて構わない。版番号は日付ではなく単調増加トークンとして扱う）。
- bump 時は「過去に配布した全 `?v=` の最大値」を全 git 履歴から確認してから採番すること
  （`tools/bump-cache-version.py` が自動で確認し、下回る値なら実行を拒否する）。

**CI が自動で検証する（人の記憶に依存しない）**
`.github/workflows/cache-version-guard.yml` が全 PR と main への push で
`python3 tools/bump-cache-version.py --check` を実行し、以下を満たさなければマージを落とす。
1. 全 HTML の `?v=` と `version.json` の `build` が一致している
2. `build` が過去に配布した最大値以上（＝下げていない）
3. `js/` または `practice-test/js/` を変更したなら版番号も上がっている（bump 忘れの検出）

落ちたらログに日本語で直し方が出る。基本は `python3 tools/bump-cache-version.py <過去最大より大きい版>`
を同じコミットに含めるだけ。検証ロジックは bump 本体と同じ実装を共有しているので二重管理にならない。
※ `tools/bump-cache-version.py` は `.gitignore` の `*.py` を `!tools/bump-cache-version.py` で例外化して追跡している。

## コミットメッセージの規則
- `feat: add Reading CTW Practice 2` — 新しい問題を追加
- `fix: correct answer key in rdl practice-1` — 正解の修正
- `style: update header across all pages` — デザイン変更
- `docs: update CLAUDE.md` — ドキュメント更新

## やってはいけないこと
- js/api.js の GAS_URL を変更しない（本番URLが入っている）
- index.html の認証ロジックを変更しない
- 既存の問題ファイルの正解を勝手に変更しない（必ず確認を求めること）
- **学習者の履歴・スコアを絶対にリセットしない**（下記「履歴は絶対にリセットしない」参照）
- **朝次監査の修正実施時も同様**: バグ修正（タイマー・リンク・HTML 構造等）を行う場合でも、生徒の受講履歴・スコア
  （localStorage `training_*` / `tck_*`、sessionStorage、サーバ ANSWERS / RECORDINGS / PT_RESULTS）には一切触れない。
  これはすべての朝次監査で共通の不変ルール（`.claude/commands/audit.md` 禁止事項にも明記）。

## 履歴は絶対にリセットしない（最重要・再発防止）
お客様の取り組み履歴・スコアは**サーバ（GAS の ANSWERS シート、userId 紐付け）が唯一の正本**。
各 attempt は `Api.saveAnswers` で必ずサーバに保存される。`localStorage` / `sessionStorage` は
表示用キャッシュにすぎない（`sessionStorage` はブラウザを閉じると消える）。

- **問題ファイルの微修正・リライト・採点ロジック調整の際に、以下を消去・初期化してはならない**:
  - localStorage: `training_score_*` / `training_first_*` / `training_attempts_*` / `tck_done_*` / `tck_progress_*`
  - サーバ ANSWERS シートの行
- **表示は必ずサーバから復元する**: メニュー4枚（reading/listening/writing/speaking の menu.html）と
  my-score.html は `js/history-sync.js`（`Api.getMyHistory`）でサーバから履歴を取得し、上記 localStorage
  キーに書き戻してバッジ・スコアを描画する。これにより **どのブラウザ・デバイスで入っても同じアカウントなら
  履歴が必ず引き継がれる**。`history-sync` は追加・更新のみで、履歴を消すことは一切しない。
- **復元の優先順位**: 同一セッションの結果（sessionStorage）→ サーバ最新（localStorage `training_score_*`）→
  初回（`training_first_*`）。履歴消失後に2回目を取り組んだ場合は、**新しい方（最新の attempt）を正本として復元**する。
- サーバ側エンドポイント `getMyHistory` の本体は `docs/gas-my-history.js`（GAS にペースト＆デプロイ）。
  未デプロイでも frontend は壊れず、ローカルキャッシュ表示に degrade する。

### 全タスクのサーバ保存（`js/auth.js` の sessionStorage フック）
`auth.js` は `sessionStorage.setItem('training_score_<task>_p<N>', …)` を監視して、**全ページ共通で**:
1. **最新スコアを localStorage にミラー**（`training_score_*`）。`sessionStorage` はブラウザを閉じると消えるが
   localStorage は残るので、**同一PCならバックエンド無しでもスコアが消えない**。
2. **サーバ未保存タスクを自動で `Api.saveAnswers`**（`api.js` を必要なら遅延ロード）。対象は
   `{rdl, academic, lcr, conv, announce, talk, sentence}`（set 文字列は `"RDL P1"` 等）。
   これで別ブラウザ・別デバイスでも履歴が引き継がれる。
- **除外**（二重保存を防ぐため auto-save しない）: `ctw`（set ファイルが `"CTW PN Set X"` を保存）、
  `email`/`discussion`（`finishWriting` で保存）、`lr`/`ti`（録音を RECORDINGS シートに保存。加えて
  `speaking-recorder-hook.js` の `showComplete` で `"LR PN"`/`"TI PN"` の軽量 done 行を ANSWERS に保存し、
  別デバイスでも「提出済み」が復元される）。
- **my-score の反映**: free-response（email/discussion/lr/ti）は `training_score` を持たないため、
  `collectAttempts` は `tck_done_*`（ISO 日時）を見て status `'submitted'` 行として学習履歴に出す。
- 新タスク追加時は、独自に `saveAnswers` するか、この allowlist (`AUTO_SAVE_LABELS`) に追加するか
  どちらかで**必ずサーバ保存される状態**にすること。`training_score_*` を sessionStorage だけに書いて
  放置すると、そのタスクだけ履歴が消える（過去の RDL/Academic/LCR 等で実際に発生 → 修正済み）。
- **日付表示**: `training_score_*` の `updatedAt`（各ページが書く ISO）と `training_first_*` の `capturedAt` を
  サーバ復元時も `history-sync` が引き継ぐ。my-score の学習履歴テーブルは `fmtWhen()` で JST 整形して表示する。

### docs/gas-*.js は「デプロイ済み GAS の正本」— ずれたら監査が実物と違うものを読む
`docs/gas-*.js` は GAS にペースト＆デプロイする元であり、**GAS 側を変更したら必ず同じコミットで
docs/ も更新する**。2026-07-25 の監査で、デプロイ済みの `handleSaveAnswers_`（`clientSaveId` による
重複排除を含む）が docs/ に一切存在せず、**「重複排除は未実装」と誤判定した**（実際は実装済み）。
現在の写しは `docs/gas-save-answers.js`。
- **`docs/` は GitHub Pages でそのまま公開配信される**（リポジトリ直下に `.nojekyll` があるため
  `_` 始まり以外は全て配信対象）。リポジトリ自体も公開なので、**氏名・メールアドレス・ID などの個人情報を、
  コード・docs/・コミットメッセージ・PR のどこにも書かない**（お客さま・モニター・スタッフのすべて）。
  一覧が必要な場合は GAS のスクリプト プロパティ（`MONITOR_EMAILS` / `INTERNAL_IDS` / `STAFF_IDS` /
  `SUB_EMAIL_ALIASES`）に置く。使い方は `docs/internal-accounts.md`。
- 認証・権限・入力値の扱いなど、GAS 全体の守りの写しは `docs/gas-security.js`。
- **パスワードは暗号化して保存している（2026-12-30〜）。写しは `docs/gas-password.js`。**
  - `USERS` / `USERS_TRIAL` の B 列を直接比べたり書き込んだりしない。必ず `_passMatches_` / `_passStore_` を通す。
  - スクリプト プロパティ `PASSWORD_KEY` を消さない・書き換えない（全員がログインできなくなる）。
  - この処理が入っていない古い版のデプロイに戻さない。戻すときは、先に `RUN_passwordUndo` を実行する。
  - 管理画面でパスワードを表示できるのは、スクリプト プロパティ `PASSWORD_VIEWERS` に載せた ID だけ。
- 管理画面で一覧を増やすときは、取得した行を `cleanAdminRows` に通し、氏名と答案は `escapeHtml` で表示する。

### Practice Test（模試）の履歴
模試は `practice-test/js/api.js` の `savePtResult`/`listPtResults` で**集約 GAS（REC_URL = 本番 API_URL と同じ）**に保存。
本体は `docs/gas-pt-results.js`（`PT_RESULTS` シート、userId 紐付け、sessionId で重複排除）。results.html は
`Api.savePtResult` が無いと "history disabled" で degrade する。模試の素点/換算/Band は results.html が DOM から再収集して送る。

### 模試の「1問ずつの回答」（PT_ANSWERS）と Admin 詳細ビュー
- 回答スナップショットは `results.html` の `snapshotAnswers()` が sessionStorage / localStorage を
  正規表現で一括収集し、`Api.savePtAnswers(sessionId, snap)` で `PT_ANSWERS` に保存する。
  キーは `s:<元のキー名>` / `l:<元のキー名>`。Admin はこの名前で読むので、**別の形（`{listening:…}` など）で
  保存してはいけない**。
- `PT_ANSWERS` は (userId, sessionId) で**行ごと上書き**される。したがって
  **部分的な payload を同じ sessionId に送ると、それ以外のセクションの回答が消える**。
  実際 `listening-end.html` のリスニング再受験がこれで Reading/Writing を消していた（2026-09 修正）。
  部分保存が必要なときは必ず `Api.getPtAnswers(sessionId)` で既存を取ってからマージして送ること。
- Admin の模試詳細（`admin/index.html` の `ptParsePage` / `ptBuildBank` / `renderPtDetail`）は、
  **practice-test の各ページを同一オリジンで fetch して設問文・選択肢・正答・CTW の語を取り出す**。
  GAS の `adminGetPtKeys`（`docs/gas-pt-keys.js`）は補助にすぎず、未デプロイでも正誤・設問文が出る。
  → practice-test 側の**マークアップ規約を壊すと Admin の表示が壊れる**。維持すべき形:
  Reading = `.question-page` > `.question-text` + `label.option[data-q][data-v]` > `.option-text`、
  正答 = `var correctAnswers = {qN:'X'}` または `var answers = {qN:"X"}`、挿入問題 = `correctInsertion`、
  Listening = `questionNum:` / `questionText:` / `choices:[{letter,text}]` / `answer:`（LCR のみ `id:`）、
  CTW = `var blanks = [{given,answer}]` または `var D = { target:[{w,a,s,p}] }`。
- Speaking の録音は `RECORDINGS_PT`。回ごとの提出有無は `PT_RESULTS` の `speakingLr` / `speakingTi`。
- **録音と受験回の紐づけ（2026-09 追加）**: 受験回 ID は `Api.ptSessionId()`（`practice-test/js/api.js`）が
  `sessionStorage practice_test_session_id` に**タブ単位で1つだけ**作る。以前は results.html が
  遅延生成していたため、その前に走る Speaking の録音には紐づけ先が無かった。**results.html で
  作り直してはいけない**（`Api.ptSessionId()` を呼ぶこと）。
  - 本番の `uploadRecording` ハンドラは docs/ に写しが無いため書き換えない。代わりに録音アップロード直後に
    `Api.tagPtRecording` が `tagPtRecording`（`docs/gas-pt-recording-session.js`）を叩き、
    `RECORDINGS_PT` の**見出し名** `session_id` / `test_id` 列へ書き込む（列が無ければ右端に追加）。
    未デプロイでも録音の保存には影響しない（degrade）。
  - 過去の録音は `backfillPtRecordingSessions()` が `PT_RESULTS` の受験時刻を根拠にさかのぼって紐づける
    （引数なしは確認のみ。`{apply:true}` で書き込み。触るのは `session_id` / `test_id` 列だけ）。
  - Admin は `session_id` がある録音だけをその受験回に出し、未記録の録音は捨てずに別枠で出す。

### 復習モード（retry）ポップアップ
`auth.js` の `maybeShowRetryModal` は **1 practice につきセッション 1 回だけ**表示する（`sessionStorage tck_retry_shown_<task>_p<N>`）。
CTW の Set1→Set2 等、複数ページにまたがる practice で毎回出ないようにするため。「practice 開始時だけ」が要件。

### バッジ／予想スコアは「最新の回」表示（2026-06-30 切替・最重要）
**2026-06-30 0:00 JST（switch-over）以降の新しい取り組みからは、各 Practice の「最新の回」のスコアでバッジ・予想バンドを表示する**
（復習して伸ばせば上がり、雑に解けば下がる＝今の実力を正直に反映。お客様の明確な要望で「最高点で固定（HWM）」から方針転換）。
- **切替境界 `SCORE_CUTOFF = '2026-06-29T15:00:00Z'`**（= 6/30 0:00 JST）を `js/history-sync.js`・`my-score.html`・`js/student-history.js`（スコア救済表示）の**3箇所**に持つ。変更時は必ず全部そろえる。
- **going-forward のみ・既存表示は絶対に勝手に下げない**: switch-over **より前**の取り組みしか無い Practice／セクションは従来どおり **best＋HWM** で表示する。
  `updatedAt >= SCORE_CUTOFF` の attempt（またはその場の sessionStorage 完了）がある時だけ「最新優先」に切り替わり、そのセクションは HWM クランプを**外す**（下落可）。
  → **新しく解き直すまでは誰のスコアも 1mm も動かない**。これが「今後の取り組みから」の担保。
- **glitch 0 ガード**: switch-over 後でも latest が `0/total`（開いただけ・保存不具合）の時は best にフォールバックして下げない。本物の低得点（例 5/10）は反映して下げる。
- 実装: `pickCurrent`（my-score）＝ latestIsCurrent かつ非0なら latest、それ以外 best。`readScore`（history-sync）も同ロジック。`auth.js` は localStorage ミラー時に `updatedAt=now` を必ず刻む（別タブでも「最新」と認識させるため）。
- `training_best_*`（最高点）と `tck_hwm_*`/サーバ `BANDS` は**残す**（switch-over 前のベースライン＝下げない床として機能）。`training_first_*`（初回）は予想スコアの初期値用。
- **据え置き（特定のお客さま2名）との関係**: BANDS フロアは「新しい取り組みをするまで」現在値を保持する床として今も有効。re-engage したセクションだけ最新に追従する（＝全員・今後の取り組みからの方針と一致）。**特定のお客さまの Reading を 4.5 に固定する案は本方針と矛盾するため実行しない**。
  専用関数（特定のお客さまのバンドを固定する関数）は 2026-07-25 の監査で GAS から削除した。引数なしで一発実行でき、
  誤ってドロップダウンから選ぶと本方針に反する固定値が書き込まれるため。そのお客さまのバンドは通常の `saveBands`
  （`_mergeBands_` が最高値をマージ＝床を下げない）で従来どおり維持される。
  **今後も「特定顧客のスコアを直接書き換える関数」を GAS に置かないこと。**

### 中断（Resume）のサーバ同期＝別端末で再開できる
中断スナップショット（`tck_progress_*`）は **サーバにも同期**する（別端末で「最初から」になるのを防ぐ）。
- `progress.js`：`save()`→`Api.saveProgress`（POST/大きい本文対応）、`clear()`→`Api.clearProgress`、`promptResume()` はローカルが無ければ `Api.getProgress` で**サーバから復元**。`api.js` 未読込のページでも遅延ロードする。
- `history-sync` の `mirrorProgress()` がメニュー hydrate 時にサーバの中断をローカル `tck_progress_*` へ写し、別端末でも「中断中」バッジが出る。
- サーバ本体は `docs/gas-progress-sync.js`（`PROGRESS` シート、userId+task+practice で upsert）。**未デプロイでも従来どおりローカル中断で動作**（degrade）。

## 保存呼び出しの未定義変数（再発防止・最重要・2026-10-23）
`writing/discussion/practice-1〜10.html` が `Api.saveAnswers("Discussion PN",{…words:wordCount…})` と書いていたが、
ページ内で定義されていたのは `wc`（`wordCount` は Email ページにしか無い）。参照した瞬間に `ReferenceError` になり、
周りの `try{}catch(e){}` がそれを**黙って捨てた**。完了画面は正常時と同じ「submitted」表示、`markDone` で端末の
メニューも「提出済み」、直後に下書きも消去されるため、**7/2 から 10/23 まで有料会員の Discussion 提出が1件も
サーバに届かず、誰も気づけなかった**（修正依頼は複数回あったが、毎回「表示側」だけを確認していた）。
- `tools/check-pages.js` の検査⑤が、`Api.saveAnswers` / `savePtAnswers` / `savePtResult` の引数に
  未定義の変数があれば CI（page-guard）を落とす。
- **保存まわりを直したら、必ずシートに行が増えたことを実データで確認する**。画面・端末の表示が正しいことは
  保存できた証拠にならない。
- 保存の `catch` は空にしない（`console.error` で痕跡を残す）。
- **Writing の保存・表示まわりを触ったら `node tools/e2e/writing-save.mjs` を通す**（使い方はファイル冒頭）。
  本物のページ＋`docs/gas-*.js` の本物のハンドラで、提出→ANSWERS→生徒画面（別端末含む）→Admin までを確かめる。
- 同じテストで見つかった2件目（2026-10-24 修正）: Discussion の `restoreState` が `isWriting=!!st.started` だったため、
  **説明画面で中断した下書きを再開すると、書いても「Finish」が反応せず、時間切れでも提出されなかった**
  （自動保存も止まる）。Email と同じく再開時は常に `isWriting=true`。

## ANSWERS の重複行と、完了直後の移動で保存が消える問題（2026-10-31 修正）
- **重複行**: CTW / RDL は保存直後にページを移動するため、同じ保存（同じ `clientSaveId`）が「ページ自身」
  「離脱時の sendBeacon」「次ページの再送」から 1〜2 秒以内に届く。GAS がロック無しで「確認→追加→記録」して
  いたため全部すり抜け、同一秒に 2〜3 行入っていた。`docs/gas-save-answers.js` の `_appendAnswerOnce_` が
  `LockService` で 1 件ずつ処理する（**GAS 側への貼り付け・再デプロイが必要**）。書式も追加した行に掛ける。
- **二度押し**: CTW の `goNext()` と `auth.js` の自動保存フックに 5 秒の二度押しガード。フックは
  `updatedAt` ではなく結果そのもの（正答数・解答）で同一判定する。
- **既存の重複行は消さない**。`history-sync` の受験回数と Admin の件数は「同じ内容が 10 秒以内に続く行」を
  1 回として数える（表示上の集計のみ）。
- **保存が消える競合**: `auth.js` の自動保存は `api.js` を遅延読み込みしてから送っていたため、完了直後に
  ページを移動すると読み込みが中断され、**保存が送信待ちにすら入らず消えていた**（2 回目以降は
  reconcile でも戻らない）。`api.js` 未読込なら、その場で `tck_outbox` に同じ形で積み、読み込み後に送る。
- 検証: `tools/e2e/writing-save.mjs` の T12〜T14（T14 は修正前のコードで不合格になることを確認済み）。

## Writing 完了時の markDone / clear（再発防止）
free-response タスク（Email / Discussion）の練習ページは、**完了関数（`finishWriting`/`complete`）の中で**
`TCKProgress.clear()` と `TCKProgress.markDone()` を呼ぶこと。これを誤って `resetAll()`（リセットボタン）側に
置くと、**完了しても `tck_progress_*` が残り `tck_done_*` が立たず、メニューが「中断中」のまま**になる
（discussion practice-2〜10 で実際に発生 → 修正済み）。`resetAll()` は `clear()` のみ。
検出: 完了関数内に `markDone` があるか、`saveAnswers` 行直後を grep で確認。

## 音声生成時の必須ルール（再発防止）
- **スクリプト→音声→解答の一貫性**: 音声を生成する際、ElevenLabsに送るテキスト（スクリプト）を**必ずそのまま**解答ページの問題文（`q`フィールド等）にコピーすること。要約・言い換え・記憶による再構成は厳禁。
- **スクリプトファイルの保存**: 音声生成に使用したスクリプトは `docs/scripts/` に `{tasktype}-practice-{N}-scripts.md` として保存すること。音声と解答ページの照合に使う。
- **生成フロー**: ① スクリプトを確定 → ② スクリプトファイルを保存 → ③ ElevenLabsで音声生成 → ④ 同じスクリプトを解答ページにコピー → ⑤ base64化してHTMLに埋め込み
- **検証**: 音声埋め込み後、解答ページの問題文とスクリプトファイルの内容が完全一致するか必ず確認すること
- **ポーズ仕様**: ターン交代・節間の沈黙時間は `docs/audio-pause-spec.md` の標準（デフォルト 400–600 ms、上限 1500 ms）に従う。SSML `<break time="500ms"/>` をスクリプトに必ず明示すること。生成後は `audit_audio.py` で検証、外れ値が出れば `normalize_audio.py` で正規化。

## 画面デザイン（2026-12 刷新）
- 色・文字は TCK Workshop デザインシステムに準拠。共通部品は `css/reps.css`（`.r-` で始まるクラス：ヘッダー・カード・
  リング・スタンプ・ステッカー等）、技能メニューは `css/reps-menu.css`、問題／解答ページの控えめなアクセントは `css/reps-practice.css`。
- `css/common.css` の変数（`--green` `--paper` `--font-en` 等）は名前を残して値だけデザインシステムの色・端末内フォント
  （Meiryo → Hiragino Sans → Yu Gothic → Noto Sans JP）に置き換えてある。**外部フォント（Google Fonts）は読み込まない**。
- 新しいページ・部品でも旧パレット（#007646 / #F5E9D3 / #FBF6EC / Manrope 等）や絵文字アイコンは使わない。アイコンは Lucide の inline SVG。
- 文字はアプリ全体で1書体。例外は問題文の中で本物の書類に見せるための書体（RDL のレシート・新聞記事・サイン）のみ。

## HTML 生成時の再発防止チェック（過去のバグ）
- **`\u####` リテラル**: HTML テキスト（`<script>` の外側）に `✅` 等の Unicode escape を埋め込まない。実際の文字（✅、→ など）を直接書くこと。JS 文字列内の `'✅'` は OK（パーサが解釈する）。
- **データ整合性 (LCR系)**: 練習ページの `questions` と解答ページの `QS` が一致しない事故が過去発生。新規生成時は同じソースから両ファイルを派生させること。`{choices:[{letter,text}],answer:N}` のような数値 index 形式を使う場合、比較コードも数値で行うか letter に正規化する一文を入れる。
- **EN テキスト混入**: メニュー・全画面で日本語 UI を使う場合は `<span class="jp">…</span><span class="en">…</span>` のペアで bilingual 化。片方だけ書くと言語切替時に空表示になる。
- **基底 CSS の前提**: `css/common.css` は design tokens + i18n primitive のみ。`.header` `.back-pill` `.user-pill` 等のページ chrome は各 HTML の inline `<style>` で持つこと。
- **CTW 入力欄スペーシング**: `.sh{margin-right:.22em}` `.word-blank{margin-right:.45em}` を必ず適用（短すぎると「a m■■don't」が「am◆◆don't」と詰まって読みづらい）。
- **Build a Sentence ピリオド**: 文末の `.` `!` `?` を word bank の最後の piece に含めない（最後の piece が一目で判別できてしまうため）。`fixedEnd` に移動。
- **lang-toggle handler 欠落（解説・tips ページ）**: `data-lang-btn="jp"` `data-lang-btn="en"` のボタンを top-nav に置く HTML には、対応する click handler の inline JS（`setLang()` 関数 + `body.setAttribute('data-lang', l)` + `localStorage.setItem('tck_lang', l)`）を `</body>` 直前に**必ず**含めること。`progress.js` の handler は練習ページの floating cluster 用で、静的 top-nav ボタンには attach されない。検出grep: `grep -L 'setLang(b.getAttribute' $(grep -l 'data-lang-btn' …)`
- **練習ページの script 読み込み順**: `<script src="../../js/progress.js">` は inline `<script>` より**前に**置くこと。後ろに置くと inline script 内の `if(window.TCKProgress) TCKProgress.mountExitButton(...)` が undefined チェックに引っかかり、フローティング言語トグル・終了ボタン・再開プロンプトが表示されない。同様に `auth.js` `difficulty-badge.js` も依存される箇所より先に置く（auth.js は DOMContentLoaded 自動初期化があるので致命的ではないが、原則先に置く）。
- **重複 `id` 属性**: 解説ページで既存問題を renumber する際、新規追加 card と旧 card で `id="card4"` 等が重複しないか確認すること。`grep -o 'id="card[0-9]*"' file | sort -u | wc -l` で件数チェック。
- **解説の jp/en 内容ズレ**: 既存解説の翻訳作業で `<span class="jp">…</span>` 内に他問の解説テキストが混入する事故が過去発生（practice-1, 2, 3, 4 academic answers の旧 Q4-Q6 で発覚）。renumber や追加時は必ず両言語の内容が同じ設問について述べているか確認。

## kickstart HW形式への準拠（重要）
すべてのタスクはTOEFL kickstart HWの形式を踏襲する。参照先: `toefl-kickstart-hw` リポジトリ。
- **Listening (LCR/Conv/Announce/Talk)**: スタートオーバーレイ→音声再生→1問ずつ表示→タイマー→自動進行→結果画面
- **Speaking (LR/TI)**: Instructionページ→音声再生→カウントダウンの逐次進行
- **Writing (Discussion/Email/Sentence)**: Instructionページ→タイマー付きライティング→完了画面
- **Reading (CTW)**: 1セット1ファイル（`practice-{N}-set-{1,2}.html`）、セット間はNext→ファイル遷移
- **Reading (Academic/RDL)**: Split layout、1問ずつ表示

## Build a Sentence 複数正解対応
- `altAnswers` フィールドで別解を定義（配列の配列）
- 採点ロジック: `answer` OR `altAnswers` のいずれかに一致すれば正解
- 解答解説ページ: 別解がある場合は `alt` フィールドで表記
- 並列構造（both...and, X or Y, リスト順序）の入れ替えが主なケース
- 新規問題作成時も別解の有無を必ず確認すること

## Sentence Insertion問題の注意事項
- Academic Passageの挿入問題は正解が1箇所のみでなければならない
- 複数箇所にinsertできてしまう問題は修正が必要
- 新規作成時: 挿入文にdiscourse markers（However, In addition等）や代名詞参照を入れ、正解位置を一意にすること

## 問題作成時の参照先
- `.claude/commands/` にあるスラッシュコマンドの仕様書を必ず読むこと
- `docs/topic-history.md` でトピック重複を確認し、作成後は同ファイルに追記すること（以前は技能別4分割 `docs/history-{技能}.md` を想定していたが、実体は単一ファイルに統合されている）
- PPTXの攻略コツを解答解説に組み込むこと

## ETS 公式 TOEFL iBT 2026 仕様準拠状況（2026-06-14 最終確認）

`.claude/commands/` 内の各 `.md` 仕様書は ETS 公式 2026 仕様と整合済み。冒頭に「✅ ETS 公式準拠済み」バナーがある仕様書は、Routines / audit による公式準拠チェックでは合格扱い。

| タスク | 公式パッセージ語数 | 公式問題数 |
|---|---|---|
| CTW | 70-100 語 | 10 incomplete words（floor(n/2) 削除・厳密交互・v3.5.2） |
| RDL | 15-150 語（典型 60-120） | 2-3 問/パッセージ |
| Academic Passage | **180-220 語**（公式: 約 200 語、Standard / Harder で語数差なし） | 5 問/パッセージ |
| Academic Talk | — | 4 問/talk |
| Email | — | 1 問・7 分 |
| Discussion | — | 1 問・10 分 |

仕様書を変更する場合は、公式から逸脱していないか確認の上、バナーの最終確認日を更新すること。

### タイマー値（確定・2026-06-16）
画面表示・JS実装・仕様書（`.claude/commands/`）の3者を必ず一致させること。
| タスク | 1問/全体の時間 | 根拠 |
|---|---|---|
| LCR | 20 秒/問 | ETS 公式で唯一明示された問題別タイマー |
| Conversation | 20 秒/問 | |
| Announcement | **20 秒/問** | ETS は問題別秒数を非公開（アダプティブ・回答中のみカウント）。第三者目安「約30秒/問」を踏まえた設計値 |
| Academic Talk | **30 秒/問** | 同上。第三者目安「約30秒/問」に整合 |
| Build a Sentence | **7 分（420秒）固定・10問** | 多数ソースが「10問・約7分（6:50≈7分）」で一致 |
| Write an Email | 7 分 | ETS 公式 |
| Academic Discussion | 10 分 | ETS 公式 |
| RDL | 10 分 | Reading 全体 約30分を CTW/RDL/Academic で配分。RDL 単独25分は不成立のため約10分（ETS は問題別非公開・設計判断） |
| Take an Interview | 45 秒/問 | 仕様書・表示に整合 |
| Listen & Repeat | 文ごと | — |
※ Listening の問題別秒数は ETS 非公開のため設計判断。変更時はこの表とソース（Test Resources / Writing30 / Study.com 等）を更新。
