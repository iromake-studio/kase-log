// ==========================================================
// 設定まわり(settings.js)
//
//  1. バックアップ・復元 + 初回の免責(同意)画面       … 元 backup.js
//  2. 設定タブの折りたたみ(詳細設定 / ご利用にあたって) … 元 settings-tidy.js
//  3. 勤務履歴(設定の中から開く画面)の移動まわり       … 元 history-move.js
//  4. ご意見・不具合を送る + バージョン表示             … 元 feedback.js
//
// 設定タブの並び順や見出しは index.html に書いてあります。
// ==========================================================

// ==========================================================
// 【1. バックアップ・免責】
// ==========================================================
// ==========================================================
// バックアップ・復元 + 免責表示
// 【v5】年収の壁の設定(wage_walls)もバックアップに含めるようにした
// ==========================================================
(function () {
  const BACKUP_KEYS = { workplaces: "wage_workplaces", shifts: "wage_shifts", settings: "wage_settings", walls: "wage_walls" };
  const REMIND_DAYS = 30;

  // 文章は disclaimer-text.js から読み込む(読み込めなかったときの最低限の予備つき)
  const FALLBACK = {
    version: 0,
    intro: "",
    items: [{ level: "important", title: "ご利用にあたって", body: "表示される金額は**目安**であり、正確性を保証するものではありません。データはこの端末内に保存されます。" }],
  };
  function getDisclaimer() {
    const d = window.DISCLAIMER_TEXT;
    return d && Array.isArray(d.items) && d.items.length > 0 ? d : FALLBACK;
  }

  // 本文用: 上の無害化をしたあとで、強調の印と改行だけをHTMLに変換する
  //   **文字** → マーカー強調 / !!文字!! → 赤字 / 改行 → <br>
  function rich(str) {
    return esc(str)
      .replace(/\*\*([\s\S]+?)\*\*/g, '<mark class="disc-em">$1</mark>')
      .replace(/!!([\s\S]+?)!!/g, '<span class="disc-warn">$1</span>')
      .replace(/\n/g, "<br>");
  }

  function disclaimerItemsHtml() {
    return getDisclaimer().items.map((it, i) => `
      <div class="disc-item${it.level === "important" ? " disc-item-important" : ""}">
        <div class="disc-num">${i + 1}</div>
        <div class="disc-main">
          <div class="disc-title">${esc(it.title)}</div>
          <p class="disc-text">${rich(it.body)}</p>
        </div>
      </div>
    `).join("");
  }

  // ---------- export ----------
  function buildBackup() {
    const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
    return {
      app: "wage-manager",
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        workplaces: read(BACKUP_KEYS.workplaces) || [],
        shifts: read(BACKUP_KEYS.shifts) || [],
        settings: read(BACKUP_KEYS.settings) || {},
        walls: read(BACKUP_KEYS.walls), // 年収の壁の設定(まだ使っていなければ null)
      },
    };
  }

  function backupFileName() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `kaselog-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
  }

  async function exportBackup() {
    const json = JSON.stringify(buildBackup(), null, 2);
    const name = backupFileName();
    const file = new File([json], name, { type: "application/json" });

    // スマホはまず共有シート(ファイルに保存/LINE/メール等)を試す
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "かせログのバックアップ" });
        saveMeta({ lastBackupAt: new Date().toISOString() });
        refreshStatus();
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return; // ユーザーがキャンセル
        // それ以外は通常のダウンロードにフォールバック
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    saveMeta({ lastBackupAt: new Date().toISOString() });
    refreshStatus();
  }

  async function copyBackup() {
    const json = JSON.stringify(buildBackup());
    try {
      await navigator.clipboard.writeText(json);
      showNotice("コピーしました。メモアプリなどに貼り付けて保管してください。");
      saveMeta({ lastBackupAt: new Date().toISOString() });
      refreshStatus();
    } catch (e) {
      showNotice("コピーに失敗しました。「ファイルに保存」をお使いください。");
    }
  }

  // ---------- import ----------
  function validateBackup(obj) {
    if (!obj || typeof obj !== "object" || obj.app !== "wage-manager" || !obj.data) return "このアプリのバックアップファイルではありません。";
    const { workplaces, shifts, settings } = obj.data;
    if (!Array.isArray(workplaces) || !Array.isArray(shifts)) return "バックアップの形式が正しくありません。";
    const okWp = workplaces.every((w) => w && typeof w.id === "string" && typeof w.name === "string" && Array.isArray(w.rates));
    const okSh = shifts.every((s) => s && typeof s.id === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.date || "") && typeof s.start === "string" && typeof s.end === "string");
    if (!okWp || !okSh) return "バックアップの中身に不正なデータがあります。";
    if (settings && typeof settings !== "object") return "設定データの形式が正しくありません。";
    const walls = obj.data.walls; // 古いバックアップには無いので、あれば検証する
    if (walls != null && (typeof walls !== "object" || !Array.isArray(walls.walls))) return "年収の壁の設定の形式が正しくありません。";
    return null;
  }

  function applyBackup(obj) {
    // 復元前の状態を1世代だけ退避(復元を間違えたとき用)
    try { localStorage.setItem("wage_prev_restore", JSON.stringify(buildBackup())); } catch (e) {}
    localStorage.setItem(BACKUP_KEYS.workplaces, JSON.stringify(obj.data.workplaces));
    localStorage.setItem(BACKUP_KEYS.shifts, JSON.stringify(obj.data.shifts));
    localStorage.setItem(BACKUP_KEYS.settings, JSON.stringify(obj.data.settings || {}));
    if (obj.data.walls) localStorage.setItem(BACKUP_KEYS.walls, JSON.stringify(obj.data.walls)); // 古いバックアップでは今の設定を残す
    location.reload();
  }

  function handleImportText(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { showNotice("読み込めませんでした。バックアップファイル(.json)を選んでください。"); return; }
    const err = validateBackup(obj);
    if (err) { showNotice(err); return; }
    const when = obj.exportedAt ? new Date(obj.exportedAt).toLocaleString("ja-JP") : "不明";
    showConfirm(
      `このバックアップで復元しますか？\n\n作成日時: ${when}\n勤務先 ${obj.data.workplaces.length}件 / シフト ${obj.data.shifts.length}件\n\n現在のデータは上書きされます。`,
      () => applyBackup(obj),
      { title: "復元の確認", okLabel: "復元する" }
    );
  }

  function pickFile() {
    const input = document.createElement("input");
    input.type = "file"; input.accept = "application/json,.json";
    input.onchange = () => {
      const f = input.files && input.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => handleImportText(String(reader.result));
      reader.readAsText(f);
    };
    input.click();
  }

  // ---------- UI: settings section ----------
  function daysSince(iso) {
    if (!iso) return null;
    return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  }

  function refreshStatus() {
    const el = document.getElementById("backup-status");
    if (!el) return;
    const meta = loadMeta();
    const d = daysSince(meta.lastBackupAt);
    const stale = d === null || d >= REMIND_DAYS;
    el.textContent = d === null
      ? "まだバックアップを取っていません"
      : `最終バックアップ: ${new Date(meta.lastBackupAt).toLocaleDateString("ja-JP")}(${d === 0 ? "今日" : d + "日前"})`;
    el.classList.toggle("backup-stale", stale);
  }

  // ---------- ホームのお知らせ: 30日バックアップしていないとき ----------
  const REMIND_MIN_SHIFTS = 5;   // シフトが5件以上たまってから出す(使い始めには出さない)
  const SNOOZE_DAYS = 7;         // 「あとで」を押したら、7日は出さない
  function injectBackupRemind() {
    const host = document.getElementById("home-content");
    if (!host || host.querySelector(".br-card, .gd-card")) return; // 初回ガイドが出ているあいだは出さない
    if (state.shifts.length < REMIND_MIN_SHIFTS) return;
    const meta = loadMeta();
    const d = daysSince(meta.lastBackupAt);
    if (d !== null && d < REMIND_DAYS) return;
    if (meta.backupRemindUntil && Date.now() < new Date(meta.backupRemindUntil).getTime()) return;
    const card = document.createElement("div");
    card.className = "br-card";
    card.innerHTML = `
      <div class="br-row">
        <svg class="br-ic" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 20h14"/></svg>
        <div class="br-main">
          <div class="br-title">${d === null ? "まだバックアップを取っていません" : `バックアップから${d}日たちました`}</div>
          <div class="br-body">機種変更や、ブラウザの履歴削除でデータが消えることがあります。</div>
          <div class="br-btns">
            <button type="button" class="br-later">あとで</button>
            <button type="button" class="br-go">バックアップする</button>
          </div>
        </div>
      </div>`;
    card.querySelector(".br-later").onclick = () => {
      saveMeta({ backupRemindUntil: new Date(Date.now() + SNOOZE_DAYS * 86400000).toISOString() });
      card.remove();
    };
    card.querySelector(".br-go").onclick = async () => {
      await exportBackup();
      if (daysSince(loadMeta().lastBackupAt) === 0) card.remove(); // 保存できたときだけ閉じる
    };
    host.insertBefore(card, host.firstChild);
  }
  const baseRenderHomeForBackup = renderHome;
  renderHome = function () {
    baseRenderHomeForBackup();
    try { injectBackupRemind(); } catch (e) { console.error("バックアップのお知らせでエラー", e); }
  };

  // 設定タブのバックアップ欄と、免責事項の文章(枠は index.html にあります)
  function setupSettingsSection() {
    const list = document.getElementById("disclaimer-list");
    if (list) list.innerHTML = disclaimerItemsHtml();
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    on("backup-export-btn", exportBackup);
    on("ds-more", () => openDataGuide({ fromSettings: true }));
    on("backup-copy-btn", copyBackup);
    on("backup-import-btn", pickFile);
    on("backup-paste-toggle", () => document.getElementById("backup-paste-area").classList.toggle("hidden"));
    on("backup-paste-go", () => handleImportText(document.getElementById("backup-paste-text").value.trim()));
    refreshStatus();
  }

  // ---------- UI: first-run disclaimer(大事な3点 + 全文へのリンク) ----------
  // 全文は、同意画面の上に重ねて開く。「閉じる」で同意画面に戻る
  function openFullDisclaimer() {
    if (document.getElementById("disc-full")) return;
    const ov = document.createElement("div");
    ov.className = "modal-overlay";
    ov.id = "disc-full";
    ov.style.zIndex = 110;
    ov.innerHTML = `
      <div class="modal disclaimer-modal" role="dialog" aria-modal="true" aria-labelledby="disc-full-title">
        <div class="disc-modal-head"><div class="disc-modal-title" id="disc-full-title">ご利用にあたって</div></div>
        <div class="disc-modal-body">${disclaimerItemsHtml()}<a class="terms-link" href="terms.html" target="_blank" rel="noopener">利用規約・プライバシーポリシーを見る(別のページで開きます) ›</a></div>
        <button class="btn-confirm-cancel disc-modal-btn" id="disc-full-close">閉じる</button>
      </div>`;
    document.body.appendChild(ov);
    const close = () => { document.removeEventListener("keydown", onKey); ov.remove(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
    document.getElementById("disc-full-close").onclick = close;
  }

  // 同意画面で使う線のアイコン(アプリのほかの画面とそろえた細い線)
  const ICONS = {
    flask: '<path d="M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.4 2h11.2a1.5 1.5 0 0 0 1.4-2l-5-10V3"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 7.5h7M8.5 12h2M13.5 12h2M8.5 16h2M13.5 16h2"/>',
  };
  const iconSvg = (name) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;

  // ---------- 「データの保管について」くわしい説明(同意画面と設定タブの両方から開く) ----------
  const dgIc = (p) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const DG_TILES = `
    <div class="ds-grid">
      <div class="ds-tile"><span class="ds-ic">${dgIc('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>')}</span><span class="ds-name">Chrome</span><span class="ds-tag">データA</span></div>
      <div class="ds-tile"><span class="ds-ic">${dgIc('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>')}</span><span class="ds-name">Safari</span><span class="ds-tag">データB</span></div>
      <div class="ds-tile"><span class="ds-ic">${dgIc('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>')}</span><span class="ds-name">ホーム画面のアプリ</span><span class="ds-tag">データC</span></div>
    </div>`;

  function openDataGuide(opts) {
    if (document.getElementById("dg-modal")) return;
    const fromSettings = !!(opts && opts.fromSettings);
    const ov = document.createElement("div");
    ov.className = "modal-overlay";
    ov.id = "dg-modal";
    ov.style.zIndex = 120;
    ov.innerHTML = `
      <div class="modal dg-modal" role="dialog" aria-modal="true" aria-labelledby="dg-title">
        <div class="dg-head">
          <div class="dg-title" id="dg-title">データの保管について</div>
          <button type="button" class="dg-x" id="dg-x" aria-label="閉じる">✕</button>
        </div>
        <div class="dg-body">
          <div class="dg-lead">かせログのデータは、<b>この端末の中だけ</b>に保存されます。<br>制作者のサーバーには送信されません。</div>

          <div class="dg-sec">
            <div class="dg-h"><span class="dg-n">1</span>データが保存される場所</div>
            <p class="dg-p">アプリを開いた<b>場所ごとに、別々</b>に保存されます。</p>
            ${DG_TILES}
            <div class="ds-split"><span>A・B・C は共有されません</span></div>
            <p class="dg-p">たとえば、Safariで入力したデータは、ホーム画面に追加したアプリには表示されません。アプリを開くと、データのない状態から始まります。</p>
            <div class="dg-tip">元のSafariには、データが残っています。消えたわけではありません。</div>
            <p class="dg-small">Androidやパソコンでは、保存の仕組みが端末やブラウザにより異なる場合があります。場所を変えるときは、念のためバックアップをご利用ください。</p>
          </div>

          <div class="dg-sec">
            <div class="dg-h"><span class="dg-n">2</span>データが見えなくなる主な場合</div>
            <ul class="dg-list">
              <li><b>別の場所でアプリを開いた</b><span>Chrome と Safari の切り替え、ホーム画面に追加したとき など。元の場所には残っています。</span></li>
              <li><b>機種変更をした</b><span>新しい端末には、データは引き継がれません。</span></li>
              <li><b>ブラウザの閲覧データを削除した</b><span>「サイトデータ」「履歴とWebサイトデータ」の削除でも、消えます。</span></li>
              <li><b>端末の故障・紛失</b></li>
              <li><b>iPhoneのSafariを、長期間開かなかった</b><span>Safariの仕様により、データが削除されることがあります。</span></li>
            </ul>
            <div class="dg-tip dg-tip-warn">上の2つ目以降は、バックアップがないと元に戻せません。</div>
          </div>

          <div class="dg-sec">
            <div class="dg-h"><span class="dg-n">3</span>データを守る方法 ー バックアップ</div>
            <ol class="dg-steps">
              <li>設定タブの<b>「バックアップを保存」</b>を押します。</li>
              <li>ファイルとして保存されます。<b>「テキストをコピー」</b>でメモアプリに貼り付けて保管することもできます。</li>
              <li>月に1回など、<b>定期的に</b>保存すると安心です。</li>
            </ol>
            ${fromSettings ? '<button type="button" class="btn-primary dg-go" id="dg-go">バックアップ欄へ移動する</button>' : ''}
          </div>

          <div class="dg-sec">
            <div class="dg-h"><span class="dg-n">4</span>場所や端末を変更するとき</div>
            <ol class="dg-steps">
              <li>いまの場所で<b>「バックアップを保存」</b>します。</li>
              <li>新しい場所(新しい端末)で、かせログを開きます。</li>
              <li>設定の<b>「ファイルから復元」</b>を選び、保存したファイルを読み込みます。</li>
            </ol>
            <div class="dg-tip dg-tip-warn">復元すると、新しい場所にあるデータは上書きされます。</div>
            <p class="dg-small"><b>ホーム画面に追加する前にも、バックアップを保存してください。</b>${fromSettings ? "手順は、設定の「ホーム画面に追加する」に書いています。" : "手順は、ご利用開始後の設定タブに書いています。"}</p>
          </div>

          <div class="dg-sec">
            <div class="dg-future">
              <div class="dg-future-h">今後について</div>
              <p>端末や場所が変わっても、データを引き継げるようにするため、<b>アカウント連携などの方法を検討しています</b>。時期や内容は、まだ決まっておりません。</p>
              <p>「こんな方法があると安心」というご意見がありましたら、設定タブの「ご意見・不具合を送る」からお寄せください。</p>
            </div>
          </div>

          <div class="dg-sec">
            <div class="dg-h"><span class="dg-n">?</span>よくある質問</div>
            <details class="dg-q"><summary>ホーム画面に追加したら、データが消えました。</summary><p>消えたのではなく、別の場所のため表示されていません。元のSafariで開くと、データは残っています。バックアップで、アプリ側へ移せます。</p></details>
            <details class="dg-q"><summary>パソコンとスマホで、同じデータを使えますか。</summary><p>現在はできません(自動同期には未対応です)。バックアップで移せますが、移したあとの変更は、自動では反映されません。</p></details>
            <details class="dg-q"><summary>バックアップは、どこに保存されますか。</summary><p>「バックアップを保存」では、端末にファイルとして保存されます。iPhoneでは、共有メニューの「“ファイル”に保存」などを選んでください。</p></details>
            <details class="dg-q"><summary>入力した内容は、外部に送られますか。</summary><p>制作者のサーバーには送信されません。データは、お使いの端末の中にのみ保存されます。</p></details>
          </div>
        </div>
        <button type="button" class="btn-confirm-cancel dg-close" id="dg-close">閉じる</button>
      </div>`;
    document.body.appendChild(ov);
    const close = () => { document.removeEventListener("keydown", onKey); ov.remove(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
    document.getElementById("dg-x").onclick = close;
    document.getElementById("dg-close").onclick = close;
    const go = document.getElementById("dg-go");
    if (go) go.onclick = () => {
      close();
      const el = document.getElementById("backup-export-btn");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    };
  }
  window.openDataGuide = openDataGuide;

  function summaryHtml(d) {
    const list = Array.isArray(d.summary) ? d.summary : [];
    return list.map((s) => {
      const inner = `
        <div class="cs-ic" aria-hidden="true">${iconSvg(s.icon)}</div>
        <div class="cs-main"><div class="cs-title">${esc(s.title)}</div><div class="cs-body">${esc(s.body).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")}</div>${s.guide ? '<div class="cs-more">くわしく見る ›</div>' : ""}</div>`;
      return s.guide
        ? `<button type="button" class="cs-item cs-tap" data-guide="${esc(s.guide)}">${inner}</button>`
        : `<div class="cs-item${s.emphasis ? " cs-em" : ""}">${inner}</div>`;
    }).join("");
  }

  function maybeShowDisclaimer() {
    const d = getDisclaimer();
    const meta = loadMeta();
    if (meta.disclaimerVersion === d.version) return;
    const hasSummary = Array.isArray(d.summary) && d.summary.length > 0;
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.style.zIndex = 100;
    overlay.innerHTML = `
      <div class="modal disclaimer-modal" role="dialog" aria-modal="true" aria-labelledby="disclaimer-title">
        <div class="disc-modal-head">
          <img class="disc-modal-logo" src="img/icon-96.png" alt="" width="52" height="52">
          <div class="disc-modal-title" id="disclaimer-title">${esc((window.APP && window.APP.name) || "")}へようこそ</div>
          ${d.intro ? `<p class="disc-modal-intro">${rich(d.intro)}</p>` : ""}
        </div>
        <div class="disc-modal-body">${hasSummary ? summaryHtml(d) : disclaimerItemsHtml()}</div>
        <button class="btn-primary disc-modal-btn" id="disclaimer-ok">同意して始める</button>
        ${hasSummary ? `<button type="button" class="cs-link" id="disclaimer-more">ご利用にあたって(全文)を読む ›</button>` : ""}
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelectorAll("[data-guide]").forEach((b) => { b.onclick = () => openDataGuide(); });
    const more = document.getElementById("disclaimer-more");
    if (more) more.onclick = openFullDisclaimer;
    document.getElementById("disclaimer-ok").onclick = () => {
      saveMeta({ disclaimerVersion: d.version, disclaimerAcceptedAt: new Date().toISOString() });
      overlay.remove();
    };
  }

  document.addEventListener("DOMContentLoaded", () => {
    setupSettingsSection();
    maybeShowDisclaimer();
    // 設定タブを開くたびに「最終バックアップ」表示を更新
    document.querySelectorAll('.tab-item[data-tab="settings"]').forEach((b) =>
      b.addEventListener("click", () => setTimeout(refreshStatus, 0)));
  });
})();
// ==========================================================
// 【2. 折りたたみ・3. 勤務履歴の移動】
// ==========================================================
(function () {
  // 折りたたみ(見出しの行をタップで開閉。開いている間は、見出しと中身を1つの枠にまとめて見せる)
  function wireFolds() {
    document.querySelectorAll(".st-fold").forEach((wrap) => {
      const head = wrap.querySelector(".st-fold-head");
      const body = wrap.querySelector(".st-fold-body");
      if (!head || !body) return;
      head.onclick = () => {
        const open = body.classList.toggle("hidden") === false;
        head.setAttribute("aria-expanded", String(open));
        wrap.classList.toggle("is-open", open);
        wrap.querySelector(".chevron-icon").classList.toggle("open", open);
      };
    });
  }

  // 履歴はタブにないので、設定から開く。戻るボタンと「勤務履歴」ボタンをつなぐ
  document.addEventListener("DOMContentLoaded", () => {
    wireFolds();
    const back = document.getElementById("hs-back");
    if (back) back.onclick = () => switchTab("settings");
    // ホーム画面に追加する手順: iPhone / Android の切り替え(開いている端末に合わせて、最初の表示を選ぶ)
    const seg = document.getElementById("ah-seg");
    if (seg) {
      const show = (os) => {
        seg.querySelectorAll(".segment-btn").forEach((b) => b.classList.toggle("active", b.dataset.os === os));
        document.getElementById("ah-ios").classList.toggle("hidden", os !== "ios");
        document.getElementById("ah-android").classList.toggle("hidden", os !== "android");
      };
      seg.querySelectorAll(".segment-btn").forEach((b) => { b.onclick = () => show(b.dataset.os); });
      show(/Android/i.test(navigator.userAgent) ? "android" : "ios");
    }
    const entry = document.getElementById("hs-entry-btn");
    if (entry) entry.onclick = () => switchTab("history");
  });

  // 履歴から「編集」に入ったときは、保存・取り消しのあと履歴に戻る。
  // 履歴を開いている間は、下のタブの「設定」を選択中の見た目にする
  const baseSwitchTab = switchTab;
  switchTab = function (tab, keepEditing) {
    if (state.tab === "add") {
      if (state.returnToHistory && tab === "home") tab = "history";
      state.returnToHistory = false;
    }
    baseSwitchTab(tab, keepEditing);
    if (tab === "history") {
      document.querySelectorAll(".tab-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === "settings"));
    }
  };
})();

// ==========================================================
// 【4. ご意見・不具合を送る】+ バージョン表示
// ==========================================================
(function () {
  if (typeof document === "undefined") return;

  const appName = () => (window.APP && window.APP.name) || "かせログ"; // 名前は app-config.js の1か所から
  const versionText = () => [appName(), APP_STAGE, "v" + APP_VERSION].filter(Boolean).join(" ");

  // https:// で始まる、本物のURLのときだけ「設定済み」とみなす(差し替え忘れの目印)
  const urlReady = () => /^https:\/\/[^\s/]+\.[^\s/]+/.test(FEEDBACK_FORM_URL) && !/ここに/.test(FEEDBACK_FORM_URL);

  const ICON_EXT = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>`;

  function build() {
    const wrap = document.createElement("div");
    wrap.id = "fb-wrap";
    wrap.innerHTML = `
      <div class="fb-card">
        <div class="fb-title">ご意見・不具合</div>
        <div class="fb-sub">ベータ版です。使いにくい点や不具合がありましたら、お知らせください。</div>
        <a class="fb-btn" id="fb-send" href="${esc(urlReady() ? FEEDBACK_FORM_URL : "#")}" target="_blank" rel="noopener noreferrer">
          <span>ご意見・不具合を送る</span>${ICON_EXT}
        </a>
        <div class="fb-note" id="fb-note" role="status" hidden>フォームのURLが未設定です(feedback.js の先頭で設定します)</div>
      </div>
      <div class="fb-version" id="fb-version">${esc(versionText())}</div>
      <a class="terms-link terms-link-foot" href="terms.html" target="_blank" rel="noopener">利用規約・プライバシーポリシー</a>`;
    wrap.querySelector("#fb-send").addEventListener("click", (e) => {
      if (urlReady()) return; // 設定済みなら、そのままリンクとして新しいタブで開く
      e.preventDefault();
      wrap.querySelector("#fb-note").hidden = false;
    });
    return wrap;
  }

  // 設定タブの、一番下に置く(ほかの機能があとから並べ替えても、最後に戻す)
  function place() {
    const screen = document.getElementById("screen-settings");
    if (!screen) return;
    let wrap = document.getElementById("fb-wrap");
    if (!wrap) wrap = build();
    if (screen.lastElementChild !== wrap) screen.appendChild(wrap);
  }

  document.addEventListener("DOMContentLoaded", place);
  if (document.readyState !== "loading") place();

  const baseSwitchTab = switchTab;
  switchTab = function (tab, keepEditing) {
    const r = baseSwitchTab(tab, keepEditing);
    if (tab === "settings") { try { place(); } catch (e) { console.error("設定の下の表示でエラー", e); } }
    return r;
  };
})();

// 読み込み直したとき、開いていたタブに戻す(「年収の壁」の画面は、ここまでの処理で作られるため、最後に行う)
document.addEventListener("DOMContentLoaded", () => {
  const tab = restoreTab();
  if (tab !== state.tab) switchTab(tab);
});
