/**
 * docs/gas-payment-link.js
 *   「お支払い済み」のお客さまが、自分で契約をアカウントに紐づけるための処理
 *
 * ■ 背景
 *   SUBSCRIPTIONS の user_id は「決済時にログインしていた ID」か「決済メール＝登録メール」
 *   のどちらかで埋まる。アカウントを作る前に決済し、別のメールで登録すると、どちらにも
 *   当てはまらず空欄のまま残り、支払い済みでも「未登録」と表示される。
 *
 * ■ 流れ（billing.html の「すでにお支払い済みの方」）
 *   1. requestPaymentLink : 決済メールを受け取り、紐づけ待ちの契約があれば 6 桁のコードを
 *      **そのメールアドレスへ**送る
 *   2. confirmPaymentLink : コードが合えば SUBSCRIPTIONS.user_id にその ID を書く
 *
 * ■ doGet に追加する行（getSubscription の近く）
 *     if (action === 'requestPaymentLink') return handleRequestPaymentLink_(e, callback);
 *     if (action === 'confirmPaymentLink') return handleConfirmPaymentLink_(e, callback);
 *
 * ■ 安全性
 *   - 書き込むのは **user_id が空欄で、status が active / trialing の行だけ**。
 *     すでに誰かに紐づいている契約は対象にならない（他人の契約を奪えない）。
 *   - コードは決済メールにしか届かない。画面には「契約が見つかったか」を返さない
 *     （メールアドレスを順に試して、誰が会員かを調べられないようにするため）。
 *   - コードは 10 分で失効、間違いは 5 回まで。送信は ID ごと・宛先ごとに 1 時間 5 回まで。
 *   - 1 回の確認で紐づくのは 1 契約だけ。ご兄弟の分を同じメールで 2 件決済していても、
 *     先に確認した 1 人が両方を取ってしまうことはない（開始日の古い順）。
 *   - 触るのは SUBSCRIPTIONS.user_id と、同じ customer_id の INVOICES.user_id（空欄のみ）。
 *     ANSWERS / RECORDINGS / PT_RESULTS / BANDS には一切触れない。
 *
 * ■ 前提（デプロイ済みの関数）: verifyUser_ / jsonpResponse_ / _subRank_
 */

var PAYLINK_CODE_SEC   = 600;    // コードの有効期限（秒）
var PAYLINK_RESEND_MS  = 60000;  // 同じ宛先への再送はこの間隔をあける
var PAYLINK_MAX_TRIES  = 5;
var PAYLINK_MAX_SENDS  = 5;      // 1 時間あたり

function _payLinkHash_(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
  return b.map(function (x) { return ('0' + ((x + 256) % 256).toString(16)).slice(-2); }).join('');
}

function _payLinkCode_() {
  // UUID（乱数）のハッシュから 6 桁を作る
  var n = parseInt(_payLinkHash_(Utilities.getUuid() + Utilities.getUuid()).slice(0, 12), 16) % 1000000;
  return ('000000' + n).slice(-6);
}

/* 1 時間あたりの回数制限。上限を超えたら false。 */
function _payLinkAllow_(cache, key, max) {
  var k = 'paylink_n_' + _payLinkHash_(key).slice(0, 40);
  var now = Date.now(), cur = null;
  try { cur = JSON.parse(cache.get(k) || 'null'); } catch (e) {}
  if (!cur || now >= cur.until) cur = { n: 0, until: now + 3600000 };
  if (cur.n >= max) return false;
  cur.n++;
  cache.put(k, JSON.stringify(cur), Math.max(1, Math.ceil((cur.until - now) / 1000)));
  return true;
}

/* SUBSCRIPTIONS を読み、この処理に必要な列の位置と行を返す。 */
function _payLinkSheet_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('SUBSCRIPTIONS');
  if (!sh) return null;
  var d = sh.getDataRange().getValues();
  var h = (d[0] || []).map(function (x) { return String(x || '').trim(); });
  var c = {
    user: h.indexOf('user_id'), email: h.indexOf('email'), status: h.indexOf('status'),
    cust: h.indexOf('customer_id'), start: h.indexOf('started_at')
  };
  if (c.user < 0 || c.email < 0 || c.status < 0) return null;
  return { sh: sh, d: d, c: c };
}

function _payLinkHasActive_(t, userId) {
  for (var r = 1; r < t.d.length; r++) {
    if (String(t.d[r][t.c.user] || '').trim() === String(userId) &&
        _subRank_({ status: t.d[r][t.c.status] }) === 0) return true;
  }
  return false;
}

/* 紐づけ待ちの契約（user_id が空・有効・決済メールが一致）の行番号。無ければ 0。 */
function _payLinkFindRow_(t, payEmail) {
  var hits = [];
  for (var r = 1; r < t.d.length; r++) {
    if (String(t.d[r][t.c.user] || '').trim() !== '') continue;
    if (_subRank_({ status: t.d[r][t.c.status] }) !== 0) continue;
    if (String(t.d[r][t.c.email] || '').toLowerCase().trim() !== payEmail) continue;
    var s = t.c.start >= 0 ? t.d[r][t.c.start] : '';
    hits.push({ row: r + 1, start: (s instanceof Date) ? s.toISOString() : String(s || '') });
  }
  hits.sort(function (a, b) { return a.start.localeCompare(b.start) || (a.row - b.row); });
  return hits.length ? hits[0].row : 0;
}

function handleRequestPaymentLink_(e, callback) {
  var u = verifyUser_(e.parameter.id, e.parameter.pass);
  if (!u) return jsonpResponse_(callback, { success: false, error: 'auth_failed' });

  var payEmail = String(e.parameter.payEmail || '').toLowerCase().trim();
  if (payEmail.length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(payEmail)) {
    return jsonpResponse_(callback, { success: false, error: 'invalid_email' });
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) return jsonpResponse_(callback, { success: false, error: 'busy' });
  try {
    var t = _payLinkSheet_();
    if (!t) return jsonpResponse_(callback, { success: false, error: 'not_available' });
    if (_payLinkHasActive_(t, u.userId)) return jsonpResponse_(callback, { success: false, error: 'already_active' });

    var cache = CacheService.getScriptCache();
    var key = 'paylink_' + _payLinkHash_(u.userId).slice(0, 40);
    var cur = null;
    try { cur = JSON.parse(cache.get(key) || 'null'); } catch (x) {}
    // 通信のやり直しで同じ依頼が 2 回届くことがある。直後の同じ依頼では新しいコードを作らない
    // （作ると、先に届いたメールのコードが使えなくなる）。
    if (cur && cur.email === payEmail && Date.now() - cur.at < PAYLINK_RESEND_MS) {
      return jsonpResponse_(callback, { success: true, sent: true });
    }
    if (!_payLinkAllow_(cache, 'u:' + u.userId, PAYLINK_MAX_SENDS) ||
        !_payLinkAllow_(cache, 'e:' + payEmail, PAYLINK_MAX_SENDS)) {
      return jsonpResponse_(callback, { success: false, error: 'too_many' });
    }

    var row = _payLinkFindRow_(t, payEmail);
    var code = row ? _payLinkCode_() : '';
    cache.put(key, JSON.stringify({
      email: payEmail, at: Date.now(), tries: 0,
      hash: code ? _payLinkHash_(u.userId + ':' + code) : ''
    }), PAYLINK_CODE_SEC);

    if (row) {
      try {
        _payLinkSendMail_(payEmail, code, u.userId);
      } catch (mailErr) {
        cache.remove(key);
        console.error('requestPaymentLink: メール送信に失敗 ' + mailErr);
        return jsonpResponse_(callback, { success: false, error: 'mail_failed' });
      }
    }
    // 見つからなかった場合も同じ応答にする（会員かどうかを外から調べられないように）
    return jsonpResponse_(callback, { success: true, sent: true });
  } finally {
    lock.releaseLock();
  }
}

function _payLinkSendMail_(to, code, userId) {
  // 利用者が決めた文字列は ID だけ・記号を落として載せる（文面に URL などを差し込ませない）
  var safeId = String(userId || '').replace(/[^A-Za-z0-9_.@ -]/g, '').slice(0, 40);
  MailApp.sendEmail({
    to: to,
    replyTo: 'reps-support@tckworkshop.co.jp',
    name: 'TCK Workshop',
    subject: 'TCK Reps — お支払いの確認コード',
    body:
      'TCK Reps をご利用いただきありがとうございます。\n\n' +
      'このメールアドレスでのお支払いを、次のアカウントに紐づけるための確認コードです。\n\n' +
      '　確認コード： ' + code + '\n' +
      '　紐づけ先の ID： ' + safeId + '\n\n' +
      '10 分以内に、お支払い画面でご入力ください。\n\n' +
      'お心当たりがない場合は、コードを誰にも伝えず、このメールを破棄してください。\n' +
      'コードを入力しない限り、契約の内容は変わりません。\n\n' +
      '----\n' +
      'Your TCK Reps confirmation code is ' + code + ' (valid for 10 minutes).\n' +
      'It links the payment made with this email address to the account ID above.\n' +
      'If you did not request it, please ignore this email and do not share the code.\n\n' +
      '— TCK Workshop / TCK Reps\n'
  });
}

function handleConfirmPaymentLink_(e, callback) {
  var u = verifyUser_(e.parameter.id, e.parameter.pass);
  if (!u) return jsonpResponse_(callback, { success: false, error: 'auth_failed' });
  var code = String(e.parameter.code || '').replace(/\D/g, '');
  if (code.length !== 6) return jsonpResponse_(callback, { success: false, error: 'invalid_code' });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) return jsonpResponse_(callback, { success: false, error: 'busy' });
  try {
    var t = _payLinkSheet_();
    if (!t) return jsonpResponse_(callback, { success: false, error: 'not_available' });
    // 1 回目で紐づいたあと、通信のやり直しで 2 回目が届いた場合もここで成功として返す
    if (_payLinkHasActive_(t, u.userId)) return jsonpResponse_(callback, { success: true, linked: true });

    var cache = CacheService.getScriptCache();
    var key = 'paylink_' + _payLinkHash_(u.userId).slice(0, 40);
    var cur = null;
    try { cur = JSON.parse(cache.get(key) || 'null'); } catch (x) {}
    if (!cur) return jsonpResponse_(callback, { success: false, error: 'code_expired' });
    if (cur.tries >= PAYLINK_MAX_TRIES) return jsonpResponse_(callback, { success: false, error: 'too_many' });

    if (!cur.hash || cur.hash !== _payLinkHash_(u.userId + ':' + code)) {
      cur.tries++;
      var left = Math.ceil(PAYLINK_CODE_SEC - (Date.now() - cur.at) / 1000);
      if (left > 0) cache.put(key, JSON.stringify(cur), left); else cache.remove(key);
      return jsonpResponse_(callback, { success: false, error: 'invalid_code' });
    }

    var row = _payLinkFindRow_(t, cur.email);
    cache.remove(key);
    if (!row) return jsonpResponse_(callback, { success: false, error: 'not_available' });

    var cell = t.sh.getRange(row, t.c.user + 1);
    cell.setValue(u.userId);
    try { cell.setNote(new Date().toISOString() + ' お支払いの確認コードで本人が紐づけ'); } catch (n) {}
    if (t.c.cust >= 0) _payLinkFillInvoices_(String(t.d[row - 1][t.c.cust] || ''), u.userId);
    return jsonpResponse_(callback, { success: true, linked: true });
  } finally {
    lock.releaseLock();
  }
}

/* 同じ契約の請求書にも ID を入れる（空欄だけ）。請求履歴の表示に使う。 */
function _payLinkFillInvoices_(customerId, userId) {
  if (!customerId) return;
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('INVOICES');
  if (!sh) return;
  var d = sh.getDataRange().getValues();
  var iC = d[0].indexOf('customer_id'), iU = d[0].indexOf('user_id');
  if (iC < 0 || iU < 0) return;
  for (var r = 1; r < d.length; r++) {
    if (String(d[r][iC]) === customerId && String(d[r][iU] || '').trim() === '') {
      sh.getRange(r + 1, iU + 1).setValue(userId);
    }
  }
}
