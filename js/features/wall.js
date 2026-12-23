// ==========================================================
// 年収の壁(専用タブ版 v2)
//
// ・タブバーに「年収の壁」を追加します(index.html は編集不要。JSで自動追加)
//   並び順: ホーム / 年収の壁 / ＋追加 / 勤務先 / 設定
// ・年収の壁タブ: 収入の見込み・壁ごとの状況・月ごとのグラフ・壁の設定
// ・ホーム: いちばん近い壁は、home.js のタイルで表示(タップでタブへ)
// ・金額の初期値は2026年10月時点の目安です(制度は変わるため、必ず確認してください)
// ==========================================================
(function () {
  const LS_WALLS = "wage_walls"; // { profile, basis, walls:[{id,name,amount,enabled,note}] }
  const TAB_ORDER = ["home", "wall", "add", "workplaces", "settings"];

  // ---------- 壁の初期値(給与収入ベース・円) ----------
  function presetWalls(profile, year) {
    const after2026 = year >= 2026;
    const list = [
      {
        id: "juminzei", name: "住民税", effect: "超えると住民税がかかる(翌年度から)", amount: 1100000, enabled: true,
        note: "この金額を超えると、住民税がかかります。課税されるのは翌年度です。\n東京23区など1級地・扶養なしの場合の目安で、お住まいの自治体によって変わります。2026年分の収入は、基準が上がる見込みです。\n確認先: お住まいの市区町村など",
      },
      {
        id: "shotokuzei", name: "所得税", effect: "超えると所得税がかかる", amount: after2026 ? 1780000 : 1600000, enabled: true,
        note: after2026
          ? "この金額を超えると、所得税がかかります。\n178万円は2026・2027年分の特例で、2028年分からは168万円になる予定です。\n確認先: ご家族、勤務先の年末調整のご担当など"
          : "2025年分は160万円です。",
      },
      {
        id: "kenpo", name: "健康保険の扶養", effect: profile === "student" ? "超えると親の扶養から外れる" : "超えると扶養から外れる", amount: profile === "student" ? 1500000 : 1300000, enabled: true,
        note: profile === "student"
          ? "親御さんの健康保険の扶養に入れる上限の目安です(19〜22歳)。超えると扶養から外れ、ご自身で保険に加入します。\n今後1年間の見込み収入で判定されます。\n確認先: 親御さんの勤務先(健康保険組合・協会けんぽなど)"
          : "ご家族の健康保険の扶養に入れる上限の目安です。超えると扶養から外れ、ご自身で保険に加入します。\n今後1年間の見込み収入で判定され、健康保険組合によって扱いが異なります。\n確認先: ご家族の勤務先(健康保険組合・協会けんぽなど)",
      },
    ];
    if (profile === "student") {
      list.push({
        id: "oya", name: "親の控除", effect: "超えると親の控除が段階的に減る", amount: after2026 ? 1590000 : 1500000, enabled: true,
        note: "この金額を超えると、親御さんの税金の控除(特定親族特別控除)が満額ではなくなります。一度に無くなるのではなく、収入に応じて段階的に減ります。\n確認先: ご家族、勤務先の年末調整のご担当など",
      });
    }
    return list;
  }

  function defaultWallState() {
    return { profile: "general", basis: "payday", walls: presetWalls("general", new Date().getFullYear()) };
  }

  // 名前・説明文は保存せず、いつも最新の文章(プリセット)を使う。自分で追加した壁だけ、保存した内容を使う
  function presetOf(x, profile) {
    return presetWalls(profile, 2026).find((w) => w.id === x.id); // 区分(学生/学生以外)ごとに文章が違う壁がある
  }

  function loadWalls() {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(LS_WALLS) : null;
      const w = raw ? JSON.parse(raw) : null;
      if (w && Array.isArray(w.walls)) {
        const prof = w.profile === "student" ? "student" : "general";
        return {
          profile: prof,
          basis: w.basis === "workday" ? "workday" : "payday",
          walls: w.walls.filter((x) => x && typeof x.id === "string" && typeof x.name === "string" && Number(x.amount) > 0)
            .map((x) => { const p = presetOf(x, prof) || {}; return { id: x.id, name: p.name || x.name, effect: p.effect || "", amount: Number(x.amount), enabled: x.enabled !== false, note: p.note || x.note || "" }; }),
        };
      }
    } catch (e) { /* 読めなければ初期値 */ }
    return defaultWallState();
  }

  function saveWalls(cfg) {
    try { localStorage.setItem(LS_WALLS, JSON.stringify(cfg)); } catch (e) {}
  }

  // ---------- 収入の集計 ----------
  // シフトの勤務日から「実際に給料が支払われる日」を求める(勤務先の締め日・給料日の設定を使う)
  function paydayOf(wp, dateStr) {
    const d = stripTime(new Date(dateStr + "T00:00:00"));
    if (!wp) return d;
    const y = d.getFullYear(), m = d.getMonth();
    const close = resolveDateRule(wp.closingType || "fixed", wp.closingDay, y, m);
    const pm = d > stripTime(close) ? m + 1 : m; // 締め日を過ぎていたら、次の締め期間に入る
    const base = new Date(y, pm, 1);
    const by = base.getFullYear(), bm = base.getMonth();
    const closeDate = resolveDateRule(wp.closingType || "fixed", wp.closingDay, by, bm);
    const sameMonth = resolveDateRule(wp.paydayType || "fixed", wp.payday, by, bm);
    const payday = sameMonth > closeDate ? sameMonth : resolveDateRule(wp.paydayType || "fixed", wp.payday, by, bm + 1);
    return stripTime(payday);
  }

  // その年(basis: "payday"=給料日の年 / "workday"=勤務日の年)の収入を、日付順に並べて返す
  function collectIncome(year, basis) {
    const items = [];
    state.shifts.forEach((s) => {
      const wp = state.workplaces.find((w) => w.id === s.workplaceId);
      const r = computePay(wp, s.date, s.start, s.end, s.breakMin, state.holidays);
      if (!r) return;
      const date = basis === "payday" ? paydayOf(wp, s.date) : stripTime(new Date(s.date + "T00:00:00"));
      if (date.getFullYear() !== year) return;
      items.push({ date, pay: r.pay, minutes: r.workedMinutes });
    });
    items.sort((a, b) => a.date - b.date);
    return items;
  }

  function analyze(year, cfg, today) {
    const items = collectIncome(year, cfg.basis);
    let total = 0, paid = 0, minutes = 0;
    items.forEach((it) => {
      total += it.pay; minutes += it.minutes;
      if (it.date <= today) paid += it.pay;
    });
    return { items, total, paid, upcoming: total - paid, avgHourly: minutes > 0 ? total / (minutes / 60) : null };
  }

  function crossingDate(items, amount) {
    let cum = 0;
    for (const it of items) { cum += it.pay; if (cum > amount) return it.date; }
    return null;
  }

  // 月ごとの収入(1月〜12月の12個)
  function monthlyTotals(items) {
    const arr = new Array(12).fill(0);
    items.forEach((it) => { arr[it.date.getMonth()] += it.pay; });
    return arr;
  }

  // 年末の見込み: 登録済みの収入 + 「直近3か月の月平均」 × まだシフトが入っていない残りの月
  function forecastYearEnd(year, items, total, today) {
    if (year !== today.getFullYear()) return null;
    const monthly = monthlyTotals(items);
    const m = today.getMonth();
    let lastMonth = m;
    items.forEach((it) => { if (it.date.getMonth() > lastMonth) lastMonth = it.date.getMonth(); });
    const from = Math.max(0, m - 2);
    let sum = 0;
    for (let i = from; i <= m; i++) sum += monthly[i];
    const pace = sum / (m - from + 1);
    const remaining = 11 - lastMonth;
    if (!(pace > 0) || remaining <= 0) return null;
    return { pace, remaining, value: total + pace * remaining };
  }

  if (typeof window !== "undefined") {
    window.__wallTest = { presetWalls, paydayOf, collectIncome, analyze, crossingDate, monthlyTotals, forecastYearEnd };
  }
  if (typeof document === "undefined") return; // テスト用(ブラウザ以外では画面の処理をしない)

  // ---------- 表示用の部品 ----------
  function man(yenAmount) { return `${(yenAmount / 10000).toLocaleString()}万円`; }
  function enabledWalls(cfg) {
    return cfg.walls.filter((w) => w.enabled && w.amount > 0).sort((x, y) => x.amount - y.amount);
  }

  // 説明文をタップで開く形にするか(元に戻したいときは false にするだけ)
  const WALL_FOLD_NOTES = true;
  const rowOpen = {}; // 開いている壁(画面を切り替えるまで覚えておく)

  function wallRowsHtml(a, walls, today, cfg, nextWall) {
    const when = cfg.basis === "payday" ? "給料" : "勤務";
    return walls.map((w) => {
      const ratio = a.total / w.amount;
      const st = ratio >= 1 ? "over" : ratio >= 0.85 ? "warn" : "ok";
      const pct = Math.min(100, Math.round(ratio * 100));
      const remain = w.amount - a.total;
      let msg;
      if (remain <= 0) {
        const cd = crossingDate(a.items, w.amount);
        msg = cd && cd > today
          ? `登録済みのシフトだと、${fmtDateObj(cd)}の${when}分から超えます(${yen(-remain)}オーバー)`
          : `すでに超えています(${yen(-remain)}オーバー)`;
      } else {
        // 時間は、半分以上まで近づいてから出す(遠いうちは数字が大きすぎて実感がわかないため)
        const hours = a.avgHourly && ratio >= 0.5 ? `(約${Math.round(remain / a.avgHourly).toLocaleString()}時間分)` : "";
        msg = `あと ${yen(remain)} ${hours}`;
      }
      const hasDetail = WALL_FOLD_NOTES && (w.note || w.effect);
      const isOpen = hasDetail && rowOpen[w.id];
      const detail = hasDetail
        ? `<div class="wall-detail">${w.note ? noteHtml(w.note) : `<div class="wall-set-hint wall-note"><div class="wall-note-line">${escapeHtml(w.effect)}</div></div>`}</div>`
        : "";
      return `
        <div class="wall-row wall-${st}${w === nextWall ? " wall-next" : ""}${hasDetail ? " wall-foldable" : ""}${isOpen ? " open" : ""}">
          <div class="wall-row-top"${hasDetail ? ` data-wall-row="${escapeHtml(w.id)}" role="button" tabindex="0" aria-expanded="${isOpen ? "true" : "false"}"` : ""}>
            <span class="wall-name">${escapeHtml(w.name)}${w === nextWall ? '<span class="wall-tag">いちばん近い</span>' : ""}</span>
            <span class="wall-amount">${man(w.amount)}${hasDetail ? '<span class="wall-chev" aria-hidden="true"></span>' : ""}</span>
          </div>
          ${!WALL_FOLD_NOTES && w.effect ? `<div class="wall-effect">${escapeHtml(w.effect)}</div>` : ""}
          <div class="wall-bar"><div class="wall-bar-fill" style="width:${pct}%"></div></div>
          <div class="wall-msg">${msg}</div>
          ${detail}
        </div>
      `;
    }).join("");
  }

  function chartHtml(a, year, today) {
    const monthly = monthlyTotals(a.items);
    const max = Math.max(...monthly, 1);
    const thisYear = today.getFullYear();
    return `<div class="wc-chart">${monthly.map((v, i) => {
      const isNow = year === thisYear && i === today.getMonth();
      const future = year > thisYear || (year === thisYear && i > today.getMonth());
      const cls = ["wc-col", isNow ? "wc-now" : "", future ? "wc-future" : "", v <= 0 ? "wc-zero" : ""].join(" ");
      return `<div class="${cls}">
        <div class="wc-val">${v > 0 ? (v / 10000).toFixed(1) : ""}</div>
        <div class="wc-bar-wrap"><div class="wc-bar" style="height:${v > 0 ? Math.max(3, Math.round((v / max) * 100)) : 2}%"></div></div>
        <div class="wc-m">${i + 1}</div>
      </div>`;
    }).join("")}</div>`;
  }

  // ---------- 年収の壁タブの中身 ----------
  let yearOffset = 0; // 0 = 今年 / 1 = 来年

  // たたむ・開く(開き具合は、画面を描き直しても覚えておく)
  const foldOpen = { chart: false };
  function foldHtml(key, title, sub, bodyHtml) {
    const open = foldOpen[key];
    return `
      <div class="wall-fold${open ? " is-open" : ""}">
        <button type="button" class="wall-fold-head" data-wallfold="${key}" aria-expanded="${open}">
          <span class="wall-fold-text">
            <span class="wall-fold-title">${title}</span>
            ${sub ? `<span class="wall-fold-sub">${sub}</span>` : ""}
          </span>
          <span class="chevron-icon ${open ? "open" : ""}">${ICON_CHEVRON_DOWN}</span>
        </button>
        <div class="wall-fold-body ${open ? "" : "hidden"}">${bodyHtml}</div>
      </div>`;
  }

  // すべての壁を1つのカードに並べる(いちばん近い壁には印を付ける)
  function wallsSectionHtml(a, walls, today, cfg) {
    if (walls.length === 0) {
      return `<div class="wall-card"><div class="wall-set-hint">表示する壁がありません。下の「壁の設定」でチェックを入れてください。</div></div>`;
    }
    const next = walls.find((w) => a.total < w.amount) || null;
    return `
      <div class="wall-card">
        <div class="wall-card-title">${next ? "壁までの距離" : "すべての壁を超えています"}</div>
        <div class="wall-rows wall-rows-all">${wallRowsHtml(a, walls, today, cfg, next)}</div>
      </div>`;
  }

  function renderWallMain() {
    const container = document.getElementById("wall-main");
    if (!container) return;
    const cfg = loadWalls();
    const today = stripTime(new Date());
    const year = today.getFullYear() + yearOffset;
    const a = analyze(year, cfg, today);
    const walls = enabledWalls(cfg);
    const isPayday = cfg.basis === "payday";

    // 年末の見込み
    let forecastHtml = "";
    const fc = forecastYearEnd(year, a.items, a.total, today);
    if (fc) {
      const willCross = walls.filter((w) => a.total < w.amount && fc.value >= w.amount);
      forecastHtml = `
        <div class="wall-forecast">
          このペースだと、年末には約 <b>${yen(fc.value)}</b> になりそうです。
          <span class="wall-forecast-sub">(シフト未登録の${fc.remaining}か月分を、直近3か月の月平均 ${yen(fc.pace)} で計算)</span>
          ${willCross.length ? `<div class="wall-forecast-warn">この見込みだと「${willCross.map((w) => escapeHtml(w.name)).join("」「")}」を超えそうです。</div>` : ""}
        </div>`;
    }

    container.innerHTML = `
      <div class="wall-lead" role="note">
        <span class="wall-lead-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17.3" r="0.7" fill="currentColor"/></svg></span>
        <div class="wall-lead-body">
          <div class="wall-lead-title">表示する金額は、一般的な目安です</div>
          <div class="wall-lead-text">実際の扶養や税金の判断は、ご家族・勤務先・お住まいの市区町村などにご確認ください。</div>
        </div>
      </div>
      <div class="wall-card">
        <div class="wall-income-head">
          <span class="wall-income-label">${year}年の収入(見込み)</span>
          <span class="wall-chip">${isPayday ? "給料日ベース" : "勤務日ベース"} ・ ${cfg.profile === "student" ? "学生" : "学生以外"}</span>
        </div>
        <div class="wall-income">${yenBig(a.total)}</div>
        <div class="wall-income-sub">${isPayday ? "支払い済み" : "勤務済み"} ${yen(a.paid)} ／ これから ${yen(a.upcoming)}</div>
        ${forecastHtml}
      </div>

      ${wallsSectionHtml(a, walls, today, cfg)}

      ${foldHtml("chart", "月ごとの収入グラフ", `${isPayday ? "給料が支払われる月" : "勤務した月"}で集計(万円)`, `<div class="wall-fold-card">${chartHtml(a, year, today)}</div>`)}

    `;
    // 壁をタップすると、説明と確認先が開く(画面全体は作り直さず、その行だけ開閉する)
    container.querySelectorAll("[data-wall-row]").forEach((el) => {
      const toggle = () => {
        const id = el.dataset.wallRow;
        rowOpen[id] = !rowOpen[id];
        el.closest(".wall-row").classList.toggle("open", rowOpen[id]);
        el.setAttribute("aria-expanded", rowOpen[id] ? "true" : "false");
      };
      el.onclick = toggle;
      el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } };
    });
    container.querySelectorAll("[data-wallfold]").forEach((btn) => {
      btn.onclick = () => { foldOpen[btn.dataset.wallfold] = !foldOpen[btn.dataset.wallfold]; renderWallMain(); };
    });
  }

  function renderWall() {
    document.querySelectorAll("#wall-year-seg .segment-btn").forEach((b) =>
      b.classList.toggle("active", Number(b.dataset.off) === yearOffset));
    renderWallMain();
    renderWallSettings();
  }

  // ---------- 壁の設定(年収の壁タブの下半分) ----------
  function renderWallSettings() {
    const cfg = loadWalls();
    document.querySelectorAll("#wall-profile-seg .segment-btn").forEach((b) => b.classList.toggle("active", b.dataset.profile === cfg.profile));
    document.querySelectorAll("#wall-basis-seg .segment-btn").forEach((b) => b.classList.toggle("active", b.dataset.basis === cfg.basis));

    const list = document.getElementById("wall-list");
    if (!list) return;
    list.innerHTML = cfg.walls.map((w) => `
      <div class="wall-set-row">
        <div class="wall-set-top">
          <label class="wall-set-check">
            <input type="checkbox" data-wall-toggle="${w.id}" ${w.enabled ? "checked" : ""}>
            <span class="wall-set-name">${escapeHtml(w.name)}</span>
          </label>
          <div class="wall-set-amount">
            <input type="number" step="0.1" min="0" data-wall-amount="${w.id}" value="${w.amount / 10000}">
            <span>万円</span>
            ${w.id.startsWith("c_") ? `<span class="icon-btn icon-btn-danger" data-wall-del="${w.id}">${ICON_TRASH}</span>` : ""}
          </div>
        </div>
        ${w.note ? (WALL_FOLD_NOTES ? `<details class="wall-note-fold"><summary>説明と確認先を見る</summary>${noteHtml(w.note)}</details>` : noteHtml(w.note)) : ""}
      </div>
    `).join("");

    list.querySelectorAll("[data-wall-toggle]").forEach((el) => {
      el.onchange = () => {
        const c = loadWalls(); const w = c.walls.find((x) => x.id === el.dataset.wallToggle);
        if (w) { w.enabled = el.checked; saveWalls(c); renderWallMain(); }
      };
    });
    list.querySelectorAll("[data-wall-amount]").forEach((el) => {
      el.oninput = () => {
        const v = Number(el.value);
        if (!(v > 0)) return; // 入力途中は保存しない
        const c = loadWalls(); const w = c.walls.find((x) => x.id === el.dataset.wallAmount);
        if (w) { w.amount = Math.round(v * 10000); saveWalls(c); renderWallMain(); } // 上の表示だけ更新(入力中の欄は触らない)
      };
    });
    list.querySelectorAll("[data-wall-del]").forEach((el) => {
      el.onclick = () => {
        showConfirm("この壁を削除しますか？", () => {
          const c = loadWalls(); c.walls = c.walls.filter((x) => x.id !== el.dataset.wallDel);
          saveWalls(c); renderWall();
        });
      };
    });
  }

  // 注記を行ごとに分ける(「確認先」は、別の行にして目立たせる)
  function noteHtml(note) {
    return `<div class="wall-set-hint wall-note">${String(note).split("\n").map((line) => {
      const m = line.match(/^確認先: (.*)$/);
      return m ? `<div class="wall-note-src"><b>確認先</b>${escapeHtml(m[1])}</div>` : `<div class="wall-note-line">${escapeHtml(line)}</div>`;
    }).join("")}</div>`;
  }

  function wireSettings() {
    document.getElementById("wall-set-toggle").onclick = () => {
      const open = document.getElementById("wall-set-body").classList.toggle("hidden") === false;
      document.querySelector(".wall-fold-settings").classList.toggle("is-open", open);
      document.getElementById("wall-set-toggle").setAttribute("aria-expanded", String(open));
      document.getElementById("wall-set-chev").classList.toggle("open", open);
    };
    document.querySelectorAll("#wall-year-seg .segment-btn").forEach((b) => {
      b.onclick = () => { yearOffset = Number(b.dataset.off); renderWall(); };
    });
    document.querySelectorAll("#wall-profile-seg .segment-btn").forEach((b) => {
      b.onclick = () => {
        const cfg = loadWalls();
        const next = b.dataset.profile;
        if (cfg.profile === next) return;
        showConfirm("区分を変えると、壁の金額が初期値に戻ります。(自分で追加した壁は残ります)", () => {
          cfg.profile = next;
          cfg.walls = presetWalls(next, new Date().getFullYear()).concat(cfg.walls.filter((w) => w.id.startsWith("c_")));
          saveWalls(cfg); renderWall();
        }, { title: "区分の変更", okLabel: "変更する" });
      };
    });
    document.querySelectorAll("#wall-basis-seg .segment-btn").forEach((b) => {
      b.onclick = () => { const cfg = loadWalls(); cfg.basis = b.dataset.basis; saveWalls(cfg); renderWall(); };
    });
    document.getElementById("wall-add-btn").onclick = () => {
      const name = document.getElementById("wall-add-name").value.trim();
      const manVal = Number(document.getElementById("wall-add-amount").value);
      if (!name || !(manVal > 0)) { showNotice("壁の名前と、金額(万円)を入力してください"); return; }
      const cfg = loadWalls();
      cfg.walls.push({ id: `c_${Date.now()}`, name, amount: Math.round(manVal * 10000), enabled: true, note: "" });
      saveWalls(cfg);
      document.getElementById("wall-add-name").value = "";
      document.getElementById("wall-add-amount").value = "";
      renderWall();
    };
    document.getElementById("wall-reset-btn").onclick = () => {
      showConfirm("壁の金額を初期値に戻しますか？(自分で追加した壁は残ります)", () => {
        const cfg = loadWalls();
        cfg.walls = presetWalls(cfg.profile, new Date().getFullYear()).concat(cfg.walls.filter((w) => w.id.startsWith("c_")));
        saveWalls(cfg); renderWall();
      }, { title: "初期値に戻す", okLabel: "戻す" });
    };
  }

  // ---------- タブと画面を追加 ----------
  function injectScreenAndTab() {
    if (document.getElementById("screen-wall")) return;
    const app = document.querySelector(".app");
    const tabbar = document.querySelector(".tabbar");
    if (!app || !tabbar) return;

    const section = document.createElement("section");
    section.id = "screen-wall";
    section.className = "screen";
    section.innerHTML = `
      <div class="header-row">
        <span class="header-title">年収の壁</span>
        <div class="segment view-segment" id="wall-year-seg">
          <button class="segment-btn" data-off="0">今年</button>
          <button class="segment-btn" data-off="1">来年</button>
        </div>
      </div>
      <div id="wall-main" class="list-pad"></div>

      <div class="wall-fold wall-fold-settings">
        <button type="button" class="wall-fold-head" id="wall-set-toggle" aria-expanded="false">
          <span class="wall-fold-text">
            <span class="wall-fold-title">壁の設定</span>
            <span class="wall-fold-sub">区分・集計の基準・金額の変更</span>
          </span>
          <span class="chevron-icon" id="wall-set-chev">${ICON_CHEVRON_DOWN}</span>
        </button>
      <div class="wall-fold-body hidden" id="wall-set-body">
      <div class="list-pad">
        <div class="card pad-14">
          <div class="wall-set-label">あなたの区分</div>
          <div class="segment" id="wall-profile-seg">
            <button class="segment-btn" data-profile="general">学生以外</button>
            <button class="segment-btn" data-profile="student">学生(19〜22歳)</button>
          </div>
          <div class="wall-set-label">集計の基準</div>
          <div class="segment" id="wall-basis-seg" style="margin-bottom:8px">
            <button class="segment-btn" data-basis="payday">給料日ベース</button>
            <button class="segment-btn" data-basis="workday">勤務日ベース</button>
          </div>
          <div class="wall-set-hint">税金は「給料が支払われた年」で数えるため、給料日ベースをおすすめします。(12月勤務分が1月払いの場合は、翌年の収入になります)</div>
        </div>
      </div>

      <div class="list-pad" style="margin-top:16px">
        <div class="wall-set-head">表示する壁と金額</div>
        <div class="wall-set-hint wall-set-head-sub">チェックを入れた壁が、上の画面に表示されます。金額は2026年10月時点の目安です。制度が変わったときは、ご自身で直せます。</div>
        <div class="card" id="wall-list"></div>

        <div class="wall-set-head" style="margin-top:16px">自分の壁を追加</div>
        <div class="wall-set-hint wall-set-head-sub">勤務先の手当の基準など、気になる金額を追加できます。</div>
        <div class="wall-add-row">
          <input type="text" id="wall-add-name" class="modal-input" placeholder="名前(例: 手当)">
          <input type="number" id="wall-add-amount" class="modal-input wall-add-amount" placeholder="万円" step="0.1" min="0">
          <button class="btn-small" id="wall-add-btn">追加</button>
        </div>

        <div class="card pad-14 wall-info" style="margin-top:16px">
          <div class="wall-set-head" style="margin:0 0 6px">社会保険(勤務先)について</div>
          <div class="wall-set-hint wall-note">
            <div class="wall-note-line">2026年10月から、「月額8.8万円(年収約106万円)以上」という条件はなくなりました。</div>
            <div class="wall-note-line">勤務先の社会保険に入るのは、次のすべてに当てはまる場合です。</div>
            <ul class="wall-note-list">
              <li>週の所定労働時間が20時間以上</li>
              <li>従業員51人以上の企業(2027年10月から、対象が順に広がります)</li>
              <li>昼間の学生ではない</li>
            </ul>
            <div class="wall-note-src"><b>確認先</b>アルバイト先など</div>
          </div>
        </div>

        <button class="rate-add-btn" id="wall-reset-btn" style="width:100%;margin:16px 0 4px">壁の金額を初期値(2026年の目安)に戻す</button>
      </div>
      </div>
      </div>
    `;
    app.insertBefore(section, tabbar);

    const btn = document.createElement("button");
    btn.className = "tab-item";
    btn.dataset.tab = "wall";
    btn.innerHTML = `<span class="tab-icon"><svg class="tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V11M12 20V4M19 20v-6"/><path d="M3 20h18"/></svg></span><span class="tab-label">年収の壁</span>`;
    btn.addEventListener("click", () => switchTab("wall"));
    tabbar.appendChild(btn);

    // 並び順: ホーム / 年収の壁 / ＋追加 / 勤務先 / 設定
    TAB_ORDER.forEach((t) => {
      const b = tabbar.querySelector(`.tab-item[data-tab="${t}"]`);
      if (b) tabbar.appendChild(b);
    });

    wireSettings();
  }

  const baseRenderCurrentScreen = renderCurrentScreen;
  renderCurrentScreen = function () {
    baseRenderCurrentScreen();
    if (state.tab === "wall") renderWall();
  };

  // ---------- ホーム用: いちばん近い壁の情報(表示は home.js のタイルが行う) ----------
  // 戻り値: { st: "ok"|"warn"|"over", name, main, pct }  / 表示するものがなければ null
  window.wallHomeInfo = function () {
    const cfg = loadWalls();
    const today = stripTime(new Date());
    const a = analyze(today.getFullYear(), cfg, today);
    const walls = enabledWalls(cfg);
    if (walls.length === 0 || a.items.length === 0) return null; // 今年のシフトがなければ出さない

    const w = walls.find((x) => a.total < x.amount);
    if (w) {
      const ratio = a.total / w.amount;
      return {
        st: ratio >= 0.85 ? "warn" : "ok",
        pct: Math.round(ratio * 100),
        name: `${w.name}(${man(w.amount)})`,
        main: `あと${yen(w.amount - a.total)}`,
      };
    }
    const last = walls[walls.length - 1];
    return { st: "over", pct: 100, name: `最大の壁: ${last.name}(${man(last.amount)})`, main: "すべての壁を超えています" };
  };

  document.addEventListener("DOMContentLoaded", injectScreenAndTab);
})();