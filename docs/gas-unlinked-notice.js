/**
 * docs/gas-unlinked-notice.js — 支払い済みなのに紐づいていない契約を、毎日スタッフに知らせる
 *
 * 決済したメールと違うメールで登録すると、SUBSCRIPTIONS.user_id が空のまま残り、
 * お客さまには「未登録」と表示される。問い合わせの前に気づけるようにする。
 *
 * ■ しくみ
 *   - 毎日の runDailyBackfill の最後に notifyUnlinkedSubscriptions を実行する。
 *   - 対象は、有効な契約（active / trialing）で、開始から 24 時間たっても user_id が空の行。
 *   - 同じ契約は 7 日に 1 回だけ知らせる。対象が無い日は何も送らない。
 *   - メールアドレスは伏せ字にし、シートの行番号で特定する。
 *   - シートは読むだけ。知らせた記録はスクリプト プロパティ UNLINKED_NOTIFIED に置く。
 */
var UNLINKED_NOTICE_TO = 'reps-support@tckworkshop.co.jp';

function _unlinkedRows_() {
  var t = _payLinkSheet_();   // docs/gas-payment-link.js
  if (!t) return [];
  var out = [], limit = Date.now() - 24 * 3600 * 1000;
  for (var r = 1; r < t.d.length; r++) {
    if (String(t.d[r][t.c.user] || '').trim() !== '') continue;
    if (_subRank_({ status: t.d[r][t.c.status] }) !== 0) continue;
    var at = t.c.start >= 0 && t.d[r][t.c.start] ? new Date(t.d[r][t.c.start]).getTime() : 0;
    if (at && at > limit) continue;   // 登録の途中かもしれないので 1 日待つ
    out.push({
      row: r + 1,
      id: String((t.c.cust >= 0 && t.d[r][t.c.cust]) || ('row' + (r + 1))),
      mail: _srMask_(t.d[r][t.c.email]),
      start: at ? Utilities.formatDate(new Date(at), 'Asia/Tokyo', 'yyyy/MM/dd') : '不明'
    });
  }
  return out;
}

function notifyUnlinkedSubscriptions() {
  var props = PropertiesService.getScriptProperties();
  var sent = {};
  try { sent = JSON.parse(props.getProperty('UNLINKED_NOTIFIED') || '{}') || {}; } catch (e) {}
  var rows = _unlinkedRows_(), now = Date.now(), keep = {};
  var due = rows.filter(function (x) { return !(sent[x.id] && now - sent[x.id] < 7 * 86400000); });
  if (due.length) {
    MailApp.sendEmail({
      to: UNLINKED_NOTICE_TO,
      subject: '【TCK Reps】紐づいていない契約が ' + due.length + ' 件あります',
      body:
        'お支払い済みですが、アカウントに紐づいていない契約です。\n' +
        'お客さまには「サブスクリプション未登録」と表示されている可能性があります。\n\n' +
        due.map(function (x) {
          return '・SUBSCRIPTIONS ' + x.row + ' 行目 ／ 決済メール ' + x.mail + ' ／ 開始 ' + x.start;
        }).join('\n') +
        '\n\n■ 対応\n' +
        '1. シートのその行で決済メールを確認し、USERS にご本人の登録があるか調べる\n' +
        '2. 登録がある場合：B 列（user_id）に USERS の ID を大文字・小文字もそのまま入力する\n' +
        '3. 登録がない場合：決済メールあてに登録のご案内を送る\n' +
        '   （お客さまご自身でも、お支払い画面の「すでにお支払い済みの方」から紐づけられます）\n\n' +
        '同じ契約のお知らせは 7 日に 1 回です。\n'
    });
  }
  // 解決した契約の記録は消し、残っている分だけ覚えておく
  rows.forEach(function (x) { keep[x.id] = due.indexOf(x) !== -1 ? now : sent[x.id]; });
  props.setProperty('UNLINKED_NOTIFIED', JSON.stringify(keep));
  Logger.log('紐づいていない契約: ' + rows.length + ' 件 ／ 今回お知らせ: ' + due.length + ' 件');
}

/* 毎日の処理。1 つが失敗しても、残りは続ける。 */
function runDailyBackfill() {
  [['backfillSubscriptionUserIdsV2', backfillSubscriptionUserIdsV2],
   ['backfillInvoiceUserIdsV2', backfillInvoiceUserIdsV2],
   ['notifyUnlinkedSubscriptions', notifyUnlinkedSubscriptions],
   ['protectNewPasswords', protectNewPasswords]].forEach(function (x) {
    try { x[1](); } catch (err) { Logger.log('❌ ' + x[0] + ': ' + err); }
  });
}

/* 毎日の自動実行（トリガー）が無ければ作る。すでにあれば何もしない。 */
function ensureDailyTrigger_() {
  var n = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'runDailyBackfill';
  }).length;
  if (n) { Logger.log('✅ 毎日の自動実行: 設定済み（' + n + ' 件）'); return; }
  ScriptApp.newTrigger('runDailyBackfill').timeBased().everyDays(1).atHour(9).create();
  Logger.log('✅ 毎日の自動実行: 朝 9 時台に設定しました');
}

/* コードを更新したあとに 1 回だけ実行する。確認結果はすべてログに出る。 */
function RUN_afterUpdate() {
  function step(title, f) {
    Logger.log(''); Logger.log('▼ ' + title);
    try { f(); } catch (err) { Logger.log('❌ ' + err); }
  }
  step('1. セキュリティの設定', checkSecuritySettings);
  step('2. Stripe の通知を取り込む', pollStripeEvents);
  step('3. シートに載っていない契約がないか', function () { auditStripeSubscriptionsNotInSheet(); });
  step('4. 毎日の自動実行', ensureDailyTrigger_);
  step('5. 紐づいていない契約', function () {
    var rows = _unlinkedRows_();
    Logger.log(rows.length + ' 件' + (rows.length ? '' : '（問題ありません）'));
    rows.forEach(function (x) { Logger.log('   ' + x.row + ' 行目 ／ ' + x.mail + ' ／ 開始 ' + x.start); });
  });
  var p = PropertiesService.getScriptProperties().getProperties();
  step('6. 長すぎる設定値がないか', function () {
    var over = Object.keys(p).filter(function (k) { return String(p[k]).length > 9000; });
    Logger.log(over.length ? '❌ 長すぎます: ' + over.join(', ') : '✅ 問題ありません');
  });
}
