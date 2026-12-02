/**
 * docs/gas-invoice-email-column.js
 *
 * INVOICES タブの user_id の右隣（D 列）に `email` 列を置き、
 * 「この請求書がどのメールアドレスの決済か」を一目で分かるようにする。
 * ここに書く email は **Stripe で支払ったメール（決済メール）**。
 * アプリの登録メールとは違うことがある（SUB_EMAIL_ALIASES で紐づけている方など）。
 *
 * ■ シート側（2026-12-02 に実施済み）
 *   - INVOICES に D 列 `email` を挿入した（以降の列は 1 つずつ右へずれた）。
 *   - 既存行には次の式を入れてある。customer_id で SUBSCRIPTIONS の email を引き、
 *     無ければ user_id で USERS の email を引く:
 *       =IFERROR(VLOOKUP($B2,SUBSCRIPTIONS!$A:$C,3,FALSE),
 *                IFERROR(INDEX(USERS!$D:$D,MATCH($C2,USERS!$A:$A,0)),""))
 *
 * ■ GAS 側（この関数を貼り替える）
 *   GAS の appendInvoice_ は列を**見出し名で**書くので、列を挿入しても他の列は
 *   ずれない。ただし貼り替えないと、新しい請求書の email が空になり、
 *   同じ請求書の再通知（invoice.paid の後の invoice.payment_succeeded など）で
 *   既存行の email も空で上書きされる。
 *   → 既存の appendInvoice_ を下の版で丸ごと置き換え、_invoicePayerEmail_ を足す。
 *   保存 → デプロイを管理 → 編集 → 新バージョン → デプロイ。
 *
 * ■ 本番版からの変更点（それ以外は本番の appendInvoice_ と同じ）
 *   1. 行に email を入れる（_invoicePayerEmail_）。
 *   2. 既存行の更新で、新しい値が空のときは今のセルの値を残す
 *      （以前は空で上書きしていた）。
 *   3. シートを新規作成するときの見出しに email を含める。
 *
 * ※ docs/gas-invoice-userid-fallback.js と docs/gas-invoice-identity-columns.js にも
 *   appendInvoice_ があるが、どちらも古い版。**貼らないこと**。
 *   （identity-columns 版は同じ請求書の status 更新を捨ててしまう）
 */

/* 請求書の決済メールを決める。
   ① 請求書に載っている email ② SUBSCRIPTIONS の同じ customer_id の email
   ③ Stripe API の customer の email。見つからなければ ''。 */
function _invoicePayerEmail_(inv) {
  var em = inv.customer_email || (inv.customer_details && inv.customer_details.email) || '';
  if (!em && inv.customer) {
    var sub = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('SUBSCRIPTIONS');
    if (sub) {
      var sd = sub.getDataRange().getValues();
      var iC = sd[0].indexOf('customer_id'), iE = sd[0].indexOf('email');
      if (iC >= 0 && iE >= 0) {
        for (var s = 1; s < sd.length; s++) {
          if (String(sd[s][iC]) === String(inv.customer) && String(sd[s][iE] || '').trim()) {
            em = String(sd[s][iE]);
            break;
          }
        }
      }
    }
  }
  if (!em && inv.customer) {
    var cust = fetchStripe_('https://api.stripe.com/v1/customers/' + inv.customer);
    if (cust && cust.email) em = cust.email;
  }
  return String(em || '').toLowerCase().trim();
}

function appendInvoice_(inv) {
  if (!inv || !inv.id) return;
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('INVOICES');
  if (!sh) {
    sh = SpreadsheetApp.getActiveSpreadsheet().insertSheet('INVOICES');
    sh.appendRow([
      'invoice_id','customer_id','user_id','email','date','amount','currency',
      'status','description','hosted_url','pdf_url'
    ]);
  }
  var d = sh.getDataRange().getValues();
  var headers = d[0];
  var iId = headers.indexOf('invoice_id');

  var row = {
    invoice_id: inv.id,
    customer_id: inv.customer || '',
    user_id: lookupUserIdByInvoice_(inv),
    email: _invoicePayerEmail_(inv),
    date: toIsoDate_(inv.status_transitions && inv.status_transitions.paid_at
                     ? inv.status_transitions.paid_at
                     : inv.created),
    amount: inv.amount_paid || inv.amount_due || 0,
    currency: (inv.currency || 'jpy').toLowerCase(),
    status: inv.status || '',
    description: (inv.lines && inv.lines.data && inv.lines.data[0] && inv.lines.data[0].description) || '',
    hosted_url: inv.hosted_invoice_url || '',
    pdf_url: inv.invoice_pdf || ''
  };

  for (var i = 1; i < d.length; i++) {
    if (String(d[i][iId]) === String(inv.id)) {
      // 新しい値が空の列は、今入っている値を残す（email などを空で上書きしない）
      sh.getRange(i + 1, 1, 1, headers.length).setValues([
        headers.map(function (h, k) {
          var v = row[h];
          return (v === undefined || v === null || v === '') ? d[i][k] : v;
        })
      ]);
      if (row.user_id && row.customer_id) {
        backfillSubscriptionRowFor_(row.customer_id, row.user_id);
      }
      return;
    }
  }
  sh.appendRow(headers.map(function (h) { return row[h] !== undefined ? row[h] : ''; }));
  var iDate = headers.indexOf('date');
  if (iDate >= 0) sh.getRange(sh.getLastRow(), iDate + 1).setNumberFormat(DATETIME_FMT);

  if (row.user_id && row.customer_id) {
    backfillSubscriptionRowFor_(row.customer_id, row.user_id);
  }
}
