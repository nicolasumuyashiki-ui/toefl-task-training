/**
 * docs/gas-security.js — 認証・権限・入力値の扱い（デプロイ済み GAS の写し）
 *
 * ここを GAS 側で変えたら、同じコミットでこのファイルも更新する。
 *
 * ■ 守っていること
 *   - スタッフ権限は、自社ドメインのメール **かつ** スクリプト プロパティ STAFF_IDS に
 *     載っている ID だけ。登録時にメールの持ち主は確認していないので、メールだけで
 *     権限を与えない。STAFF_IDS が空なら誰も管理画面を使えない（安全側に倒す）。
 *   - doGet / doPost の入口で _secureParams_ を通し、送られた文字がシートの数式として
 *     動かないようにする（stripeWebhook は対象外）。ID は _asText_ で文字列として保存する。
 *   - パスワードの保存・照合は、必ず _passStore_ / _passMatches_（docs/gas-password.js）を
 *     通す。シートの B 列を直接比べたり、直接書き込んだりしない。
 *   - 違うパスワードを 15 分間に 10 種類試した ID は、一時的に止める。
 *   - メールを送る処理は _payLinkAllow_（docs/gas-payment-link.js）で回数を制限する。
 *   - 氏名・メール・ID の一覧はコードに書かず、スクリプト プロパティに置く。
 *
 * ■ 設定の確認: エディタで checkSecuritySettings を実行してログを見る。
 */

/* 受け取った文字列がシート上で「数式」として動かないようにする。
   先頭が = + - @ の値は、文字列として保存する。パスワードの照合や音声データは対象外。 */
function _secureParams_(e) {
  var p = (e && e.parameter) || {};
  Object.keys(p).forEach(function (k) {
    if (['pass', 'current', 'newPass', 'audioB64', 'action', 'callback'].indexOf(k) !== -1) return;
    if (typeof p[k] === 'string' && /^[=+@-]/.test(p[k])) p[k] = "'" + p[k];
  });
}

/* 必ず文字列としてセルに入れる（数式にも、0123 → 123 のような数値にも変えない）。 */
function _asText_(v) { return "'" + String(v == null ? '' : v); }

/* パスワードの総当たり対策。15 分の間に「違うパスワード」を 10 種類試した ID を止める。
   同じ古いパスワードが何度も届くだけ（開きっぱなしの画面など）では止まらない。 */
var PASS_LOCK_LIMIT = 10;
var PASS_LOCK_SEC   = 900;
var PASS_LOCK_MSG   = 'ログインの失敗が続いたため、一時的に止めています。15分ほどあけてお試しください';

function _passKey_(id) { return 'pwfail_' + _payLinkHash_(String(id)).slice(0, 40); }
function _passFails_(id) {
  try { return JSON.parse(CacheService.getScriptCache().get(_passKey_(id)) || '[]'); } catch (x) { return []; }
}
function _passLocked_(id) { return _passFails_(id).length >= PASS_LOCK_LIMIT; }
function _passFailed_(id, pass) {
  var list = _passFails_(id);
  var h = _payLinkHash_(String(id) + ':' + String(pass)).slice(0, 12);
  if (list.length >= PASS_LOCK_LIMIT || list.indexOf(h) !== -1) return;
  list.push(h);
  CacheService.getScriptCache().put(_passKey_(id), JSON.stringify(list), PASS_LOCK_SEC);
}

function verifyUser_(id, pass) {
  if (!id || !pass) return null;
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('USERS');
  var d = sh.getDataRange().getValues();
  var known = false;
  for (var i = 1; i < d.length; i++) {
    if (String(d[i][0]) !== String(id)) continue;
    known = true;
    if (!_passMatches_(d[i][1], pass)) continue;
    if (_passLocked_(id)) return null;
    return { userId: String(d[i][0]), userName: String(d[i][2] || ''), email: String(d[i][3] || '') };
  }
  if (known) _passFailed_(id, pass);
  return null;
}

function verifyStaff_(id, pass) {
  var u = verifyUser_(id, pass);
  if (!u) return null;
  if (!/@(tckworkshop\.co\.jp|tck-workshop\.com)$/.test(String(u.email || '').toLowerCase().trim())) return null;
  // 登録時にメールの持ち主は確認していないので、メールだけではスタッフと認めない。
  // スクリプト プロパティ STAFF_IDS に載せた ID だけが管理画面の機能を使える。
  if (_propList_('STAFF_IDS').indexOf(u.userId) === -1) return null;
  return u;
}

function handleRegister_(e, callback) {
  var id    = e.parameter.id,
      pass  = e.parameter.pass,
      name  = e.parameter.name  || '',
      email = e.parameter.email || '';
  if (!id || !pass || !name || !email)
    return jsonpResponse_(callback, { success: false, error: 'missing_params' });
  if (!/^[A-Za-z0-9][A-Za-z0-9_.@+ -]{1,63}$/.test(id))
    return jsonpResponse_(callback, { success: false, error: 'ID は半角英数字と _ . - @ で入力してください（2〜64文字）' });
  if (String(email).length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(String(email).trim()) || /^[=+@-]/.test(email))
    return jsonpResponse_(callback, { success: false, error: 'メールアドレスの形式をご確認ください' });
  if (String(pass).length < 4 || String(pass).length > 128)
    return jsonpResponse_(callback, { success: false, error: 'パスワードは4〜128文字で入力してください' });
  name = String(name).replace(/[<>]/g, '').slice(0, 80);

  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('USERS');
  var d = sh.getDataRange().getValues();
  var emailNorm = String(email).trim().toLowerCase();

  for (var i = 1; i < d.length; i++) {
    if (String(d[i][0]) === String(id))
      return jsonpResponse_(callback, { success: false, error: 'duplicate_id' });
    if (String(d[i][3] || '').trim().toLowerCase() === emailNorm)
      return jsonpResponse_(callback, { success: false, error: 'duplicate_email' });
  }

  var now = new Date();
  sh.appendRow([_asText_(id), _passStore_(pass), name, email, now, now, now, '']);
  try { linkSubscriptionByEmail_(id, email); } catch (e) {}
  sh.getRange(sh.getLastRow(), 5, 1, 3).setNumberFormat(DATETIME_FMT);
  return jsonpResponse_(callback, { success: true, userId: id, userName: name, email: email });
}

/* 設定の確認（エディタから実行してログを見る。書き込みはしない）。 */
function checkSecuritySettings() {
  var ok = true;
  ['STAFF_IDS', 'MONITOR_EMAILS', 'INTERNAL_IDS'].forEach(function (n) {
    var c = _propList_(n).length;
    if (!c) ok = false;
    Logger.log((c ? '✅ ' : '❌ ') + n + ': ' + c + ' 件');
  });
  Logger.log('管理画面を使える ID: ' + _propList_('STAFF_IDS').join(', '));
  Logger.log(ok ? '→ OK です。デプロイしてください。'
                : '→ 空の項目があります。デプロイせず、setupSecuritySettings を先に実行してください。');
}
