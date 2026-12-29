/**
 * docs/gas-monitor-allowlist.js — モニター（無料で使える方）の判定
 *
 * モニターのメールは個人情報なので、コードには書かない。GAS の
 * 「プロジェクトの設定 → スクリプト プロパティ → MONITOR_EMAILS」に、カンマか改行で
 * 区切って置く。追加・削除はその値を書き換えるだけでよい（再デプロイは不要）。
 *
 * 該当するメールの方には handleGetSubscription_ が status=active を返すので、
 * 画面側には一覧も判定も置かない。
 *
 * _propList_ は docs/gas-phantom-audit.js と同じもの（GAS 本体には 1 つだけ置く）。
 * handleGetSubscription_ の現行版は docs/gas-subscription-fallback.js。
 */
function isMonitorEmail_(email) {
  var needle = String(email || '').toLowerCase().trim();
  if (!needle) return false;
  return _propList_('MONITOR_EMAILS').some(function (m) { return m.toLowerCase() === needle; });
}
