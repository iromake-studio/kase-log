// ==========================================================
// かせログ - script.js(土台: 保存・計算・タブ・カレンダー・シフト追加・設定の基本部分)
// ==========================================================

// ---------- localStorage keys ----------
const LS_WORKPLACES = "wage_workplaces";
const LS_SHIFTS = "wage_shifts";
const LS_SETTINGS = "wage_settings";

// ---------- state ----------
let state = {
  tab: "home",
  workplaces: [],
  shifts: [],
  monthlyGoal: 0, // 0 = 未設定(自分で決めた金額だけを使う)
  holidays: [], // 国の祝日(アプリが自動で管理する)
  customHolidays: [], // 独自の休日 {id, date(開始日), endDate(終了日・1日だけなら空), name, wpIds: 空ならすべての勤務先}
  editingShiftId: null,
  activeWorkplaceId: null,
  editingRate: null, // null | "new" | rate object (working copy)
  editingWorkplaceId: null,
  editingTemplateId: null,
  historyView: "list", // "list" | "calendar"
  calendarMonthOffset: 0, // months from the current month, shown in the calendar view
  selectedDayDate: null, // date shown in the day-detail modal
  addFresh: false, // true when the add screen was just opened (fields start blank)
  prefillDate: null, // date to pre-fill when opening the add screen from the calendar
  returnToHistory: false, // true when a shift edit was started from the history list (so saving returns there)
  templates: [], // {id, name, workplaceId, start, end} - managed from Settings, selectable on the add screen
  multiDates: new Set(), // selected dates for the current multi-date add session
  holidayWeekdays: new Set([0]), // dow numbers treated as the "holiday" rate group (default: Sunday only)
  autoHolidayYears: [], // years for which Japanese public holidays have already been auto-added to state.holidays
};

// ---------- helpers ----------
function toMin(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
function fmtMin(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}時間${m > 0 ? m + "分" : ""}`;
}
function yen(n) {
  return `¥${Math.round(n).toLocaleString()}`;
}
function monthKey(d) {
  return `${d.getFullYear()}-${d.getMonth()}`;
}
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function dowLabel(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  return ["日", "月", "火", "水", "木", "金", "土"][d.getDay()];
}
function fmtDate(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  return `${d.getMonth() + 1}月${d.getDate()}日(${dowLabel(dateStr)})`;
}
// 独自の休日が、その日・その勤務先に当てはまるか(wpId が null のときは「すべての勤務先」が対象のものだけ)
function customHolidayApplies(dateStr, wpId) {
  return state.customHolidays.some((h) => h.date <= dateStr && dateStr <= (h.endDate || h.date) && (!h.wpIds.length || (!!wpId && h.wpIds.includes(wpId))));
}
function getDayType(dateStr, holidays, wpId) {
  const d = new Date(dateStr + "T00:00:00");
  if (state.holidayWeekdays.has(d.getDay()) || holidays.includes(dateStr) || customHolidayApplies(dateStr, wpId)) return "holiday";
  return "weekday";
}

// dow numbers (0-6) currently in each rate group, and a display label for each
function weekdayGroupDows() { return [0, 1, 2, 3, 4, 5, 6].filter((d) => !state.holidayWeekdays.has(d)); }
function holidayGroupDows() { return [0, 1, 2, 3, 4, 5, 6].filter((d) => state.holidayWeekdays.has(d)); }
function weekdayGroupLabel() { const l = weekdayGroupDows().map((d) => DOW_LABELS[d]).join("・"); return l || "（設定なし）"; }
function holidayGroupLabel() { const l = holidayGroupDows().map((d) => DOW_LABELS[d]).join("・"); return (l ? l + "・" : "") + "祝日"; }

// ---------- Japanese public holidays (auto-applied) ----------
function ymd(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function nthMonday(year, month, n) {
  const first = new Date(year, month - 1, 1);
  const offset = (8 - first.getDay()) % 7; // days until the first Monday
  return 1 + offset + (n - 1) * 7;
}
function springEquinoxDay(year) {
  return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}
function autumnEquinoxDay(year) {
  return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

// returns [{date:"YYYY-MM-DD", name}] for the given year (valid for the current Reiwa-era rule set, ~2020-2099)
function getJapanHolidays(year) {
  const list = [
    { date: ymd(year, 1, 1), name: "元日" },
    { date: ymd(year, 1, nthMonday(year, 1, 2)), name: "成人の日" },
    { date: ymd(year, 2, 11), name: "建国記念の日" },
    { date: ymd(year, 2, 23), name: "天皇誕生日" },
    { date: ymd(year, 3, springEquinoxDay(year)), name: "春分の日" },
    { date: ymd(year, 4, 29), name: "昭和の日" },
    { date: ymd(year, 5, 3), name: "憲法記念日" },
    { date: ymd(year, 5, 4), name: "みどりの日" },
    { date: ymd(year, 5, 5), name: "こどもの日" },
    { date: ymd(year, 7, nthMonday(year, 7, 3)), name: "海の日" },
    { date: ymd(year, 8, 11), name: "山の日" },
    { date: ymd(year, 9, nthMonday(year, 9, 3)), name: "敬老の日" },
    { date: ymd(year, 9, autumnEquinoxDay(year)), name: "秋分の日" },
    { date: ymd(year, 10, nthMonday(year, 10, 2)), name: "スポーツの日" },
    { date: ymd(year, 11, 3), name: "文化の日" },
    { date: ymd(year, 11, 23), name: "勤労感謝の日" },
  ].sort((a, b) => (a.date < b.date ? -1 : 1));

  const dateSet = new Set(list.map((h) => h.date));

  // 国民の休日: a day with holidays both immediately before and after it, that isn't itself
  // a holiday or a Sunday, becomes a holiday too (mainly 9/22 between 敬老の日 and 秋分の日).
  for (let i = 0; i < list.length - 1; i++) {
    const cur = new Date(list[i].date + "T00:00:00");
    const next = new Date(list[i + 1].date + "T00:00:00");
    const gapDays = Math.round((next - cur) / 86400000);
    if (gapDays === 2) {
      const between = new Date(cur);
      between.setDate(between.getDate() + 1);
      if (between.getDay() !== 0) {
        const dStr = ymd(between.getFullYear(), between.getMonth() + 1, between.getDate());
        if (!dateSet.has(dStr)) { list.push({ date: dStr, name: "国民の休日" }); dateSet.add(dStr); }
      }
    }
  }

  // 振替休日: any holiday that falls on a Sunday pushes to the next day that isn't already a holiday.
  const substitutes = [];
  list.forEach((h) => {
    const d = new Date(h.date + "T00:00:00");
    if (d.getDay() === 0) {
      const sub = new Date(d);
      do { sub.setDate(sub.getDate() + 1); } while (dateSet.has(ymd(sub.getFullYear(), sub.getMonth() + 1, sub.getDate())));
      const subStr = ymd(sub.getFullYear(), sub.getMonth() + 1, sub.getDate());
      substitutes.push({ date: subStr, name: "振替休日" });
      dateSet.add(subStr);
    }
  });

  return list.concat(substitutes).sort((a, b) => (a.date < b.date ? -1 : 1));
}

// name of the Japanese holiday on this date, if any (for display only; "" if none or a custom entry)
function japanHolidayName(dateStr) {
  const year = Number(dateStr.slice(0, 4));
  const hit = getJapanHolidays(year).find((h) => h.date === dateStr);
  return hit ? hit.name : "";
}

// auto-add Japanese public holidays for nearby years (missing ones are always filled in)
function ensureJapanHolidays() {
  const thisYear = new Date().getFullYear();
  const targetYears = [thisYear - 1, thisYear, thisYear + 1, thisYear + 2];
  let changed = false;
  targetYears.forEach((year) => {
    // 国の祝日はアプリが管理するため、足りない日があれば毎回補う
    getJapanHolidays(year).forEach((h) => {
      if (!state.holidays.includes(h.date)) { state.holidays.push(h.date); changed = true; }
    });
    if (!state.autoHolidayYears.includes(year)) { state.autoHolidayYears.push(year); changed = true; }
  });
  if (changed) state.holidays.sort();
  return changed;
}

// slice-based pay calculation across a workplace's rate windows
function computePay(workplace, dateStr, startStr, endStr, breakMin, holidays) {
  if (!workplace || !startStr || !endStr) return null;
  let start = toMin(startStr);
  let end = toMin(endStr);
  if (end <= start) end += 24 * 60; // overnight support
  const totalMinutes = end - start;
  if (totalMinutes <= 0) return null;

  const dayType = getDayType(dateStr, holidays, workplace.id);
  const rates = (workplace.rates || []).filter((r) => r.dayType === dayType);

  let gross = 0;
  let coveredMinutes = 0;
  for (const r of rates) {
    const rs = toMin(r.start);
    let re = toMin(r.end);
    if (re <= rs) re += 24 * 60;
    const overlapStart = Math.max(start, rs);
    const overlapEnd = Math.min(end, re);
    if (overlapEnd > overlapStart) {
      const mins = overlapEnd - overlapStart;
      gross += (mins / 60) * r.wage;
      coveredMinutes += mins;
    }
  }
  const uncovered = totalMinutes - coveredMinutes;
  const paidMinutes = Math.max(totalMinutes - breakMin, 0);
  const pay = totalMinutes > 0 ? gross * (paidMinutes / totalMinutes) : 0;

  return {
    pay,
    workedMinutes: paidMinutes,
    totalMinutes,
    uncoveredMinutes: uncovered > 0 ? uncovered : 0,
  };
}

// detect overlapping rate windows within the same day type
function findOverlaps(rates) {
  const flagged = new Set();
  ["weekday", "holiday"].forEach((dt) => {
    const list = rates
      .filter((r) => r.dayType === dt)
      .map((r) => ({ ...r, s: toMin(r.start), e: toMin(r.end) <= toMin(r.start) ? toMin(r.end) + 1440 : toMin(r.end) }))
      .sort((a, b) => a.s - b.s);
    for (let i = 0; i < list.length - 1; i++) {
      if (list[i].e > list[i + 1].s) {
        flagged.add(list[i].id);
        flagged.add(list[i + 1].id);
      }
    }
  });
  return flagged;
}

// ---------- persistence ----------
function save() {
  localStorage.setItem(LS_WORKPLACES, JSON.stringify(state.workplaces));
  localStorage.setItem(LS_SHIFTS, JSON.stringify(state.shifts));
  localStorage.setItem(LS_SETTINGS, JSON.stringify({
    monthlyGoal: state.monthlyGoal,
    holidays: state.holidays,
    customHolidays: state.customHolidays,
    templates: state.templates,
    holidayWeekdays: [...state.holidayWeekdays],
    autoHolidayYears: state.autoHolidayYears,
  }));
}

function load() {
  try {
    const wp = localStorage.getItem(LS_WORKPLACES);
    const sh = localStorage.getItem(LS_SHIFTS);
    const st = localStorage.getItem(LS_SETTINGS);
    state.workplaces = wp ? JSON.parse(wp) : [];
    state.shifts = sh ? JSON.parse(sh) : [];
    if (st) {
      const parsed = JSON.parse(st);
      state.monthlyGoal = typeof parsed.monthlyGoal === "number" ? parsed.monthlyGoal : 0;
      // 以前は初期値が80,000円だった。自分で決めた記録(guideGoalSet)が無いなら、未設定に戻す
      if (state.monthlyGoal === 80000 && !(loadMeta() || {}).guideGoalSet) state.monthlyGoal = 0;
      state.holidays = Array.isArray(parsed.holidays) ? parsed.holidays : [];
      if (Array.isArray(parsed.customHolidays)) {
        state.customHolidays = parsed.customHolidays
          .filter((h) => h && /^\d{4}-\d{2}-\d{2}$/.test(h.date))
          .map((h) => ({ id: h.id || `h_${h.date}`, date: h.date, endDate: /^\d{4}-\d{2}-\d{2}$/.test(h.endDate || "") && h.endDate > h.date ? h.endDate : "", name: h.name || "", wpIds: Array.isArray(h.wpIds) ? h.wpIds : [] }));
      }
      if (Array.isArray(parsed.templates)) state.templates = parsed.templates;
      if (Array.isArray(parsed.holidayWeekdays)) state.holidayWeekdays = new Set(parsed.holidayWeekdays);
      if (Array.isArray(parsed.autoHolidayYears)) state.autoHolidayYears = parsed.autoHolidayYears;
    }
  } catch (e) {
    console.error("読み込みエラー", e);
    state.workplaces = [];
    state.shifts = [];
  }
  migrateCustomHolidays();
  ensureJapanHolidays();
}

// 旧データでは、独自の休日も holidays に混ざっていたため、ここで分ける(国の祝日以外を customHolidays へ)
function migrateCustomHolidays() {
  const old = state.holidays.filter((h) => !japanHolidayName(h));
  if (old.length === 0) return;
  old.forEach((d) => {
    if (!state.customHolidays.some((h) => h.date === d && !h.wpIds.length)) {
      state.customHolidays.push({ id: `h_${d}`, date: d, endDate: "", name: "", wpIds: [] });
    }
  });
  state.holidays = state.holidays.filter((h) => !!japanHolidayName(h));
  save();
}

// ---------- tab navigation ----------
// ページを読み込み直したとき、開いていたタブのままにする(このタブを閉じるまで覚えておく)
// 入力途中になりやすい「追加」と、勤務先に紐づく「時給」画面は覚えない
const REMEMBER_TABS = ["home", "history", "wall", "workplaces", "settings"];
function rememberTab(tab) {
  try { if (REMEMBER_TABS.includes(tab)) sessionStorage.setItem("kase_tab", tab); } catch (e) {}
}
// 読み込み直す前に開いていたタブ(起動した直後に、いちど読み取っておく)
let savedTab = null;
try { savedTab = sessionStorage.getItem("kase_tab"); } catch (e) {}
function restoreTab() {
  return REMEMBER_TABS.includes(savedTab) && document.getElementById(`screen-${savedTab}`) ? savedTab : "home";
}

function switchTab(tab, keepEditing) {
  state.tab = tab;
  rememberTab(tab);
  if (!keepEditing) state.editingShiftId = null;
  if (tab === "add") state.addFresh = !keepEditing;
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  document.getElementById(`screen-${tab}`).classList.add("active");
  document.querySelectorAll(".tab-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  renderCurrentScreen();
  window.scrollTo(0, 0); // 画面を開いたとき、いつも一番上から表示する
}

function renderCurrentScreen() {
  if (state.tab === "home") renderHome();
  if (state.tab === "history") renderHistory();
  if (state.tab === "add") renderAddScreen();
  if (state.tab === "workplaces") renderWorkplaces();
  if (state.tab === "rates") renderRates();
  if (state.tab === "settings") renderSettings();
}

// ---------- HOME ----------
// ホーム画面の表示は features/home.js にあります
let homeMonthOffset = 0; // 0 = this month, 1 = next month

// ---------- HISTORY ----------
function renderHistory() {
  document.getElementById("history-list").classList.toggle("hidden", state.historyView !== "list");
  document.getElementById("history-calendar").classList.toggle("hidden", state.historyView !== "calendar");
  document.querySelectorAll("#history-view-segment .segment-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === state.historyView);
  });
  if (state.historyView === "list") renderHistoryList();
  else renderHistoryCalendar();
}

function renderHistoryList() {
  const container = document.getElementById("history-list");
  if (!container) return;
  container.classList.add("hs-list");
  const sorted = [...state.shifts].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.start < b.start ? 1 : -1)));
  if (sorted.length === 0) {
    container.innerHTML = `<div class="empty-note">まだシフトが登録されていません</div>`;
    return;
  }

  // 月ごとにまとめる(新しい月が上)
  const months = [];
  sorted.forEach((s) => {
    const key = s.date.slice(0, 7);
    let g = months[months.length - 1];
    if (!g || g.key !== key) { g = { key, items: [], total: 0 }; months.push(g); }
    const wp = state.workplaces.find((w) => w.id === s.workplaceId);
    const r = computePay(wp, s.date, s.start, s.end, s.breakMin, state.holidays);
    if (r) g.total += r.pay;
    g.items.push({ s, wp, r });
  });

  container.innerHTML = months.map((g) => `
    <div class="hs-month">
      <span class="hs-month-name">${g.key.slice(0, 4)}年${Number(g.key.slice(5))}月</span>
      <span class="hs-month-sum">${g.items.length}件 ・ ${yen(g.total)}</span>
    </div>
    <div class="card hs-card">
      ${g.items.map(({ s, wp, r }) => {
        const d = new Date(s.date + "T00:00:00");
        const dow = d.getDay();
        const hours = r ? (r.workedMinutes / 60).toFixed(1) : "";
        return `
        <div class="hs-row">
          <div class="hs-date${dow === 0 ? " hs-sun" : dow === 6 ? " hs-sat" : ""}">
            <span class="hs-d">${d.getMonth() + 1}/${d.getDate()}</span><span class="hs-w">${DOW_LABELS[dow]}</span>
          </div>
          <div class="hs-main">
            <div class="hs-wp">${escapeHtml(wp ? wp.name : "―")}</div>
            <div class="hs-time">${s.start}〜${s.end}${hours ? ` ・ ${hours}h` : ""}</div>
          </div>
          <div class="hs-pay">${r ? yen(r.pay) : "―"}</div>
          <div class="hs-acts">
            <button type="button" class="hs-ic" data-edit="${s.id}" aria-label="編集">${ICON_EDIT}</button>
            <button type="button" class="hs-ic hs-ic-del" data-delete="${s.id}" aria-label="削除">${ICON_TRASH}</button>
          </div>
        </div>`;
      }).join("")}
    </div>`).join("");

  container.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.onclick = () => {
      state.editingShiftId = btn.dataset.edit;
      state.returnToHistory = true; // 保存・取り消しのあとは、履歴に戻る
      switchTab("add", true);
    };
  });
  container.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.onclick = () => {
      showConfirm("このシフトを削除しますか？", () => {
        state.shifts = state.shifts.filter((s) => s.id !== btn.dataset.delete);
        save();
        renderHistoryList();
      });
    };
  });
}


// Renders the month-grid calendar into any container. Home and History both use this,
// sharing state.calendarMonthOffset, so navigating the month in either one keeps both in sync.
function renderCalendarInto(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const base = new Date();
  base.setDate(1);
  base.setMonth(base.getMonth() + state.calendarMonthOffset);
  const year = base.getFullYear();
  const month = base.getMonth(); // 0-11
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayIso = todayStr();

  // group shifts by date for this month
  const byDate = {};
  state.shifts.forEach((s) => {
    const d = new Date(s.date + "T00:00:00");
    if (d.getFullYear() === year && d.getMonth() === month) {
      (byDate[s.date] = byDate[s.date] || []).push(s);
    }
  });

  const dowLabels = ["日", "月", "火", "水", "木", "金", "土"];
  let cellsHtml = "";
  for (let i = 0; i < firstDow; i++) cellsHtml += `<div class="calendar-cell empty"></div>`;
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const dayShifts = byDate[dateStr] || [];
    let totalPay = 0, totalMinutes = 0;
    dayShifts.forEach((s) => {
      const wp = state.workplaces.find((w) => w.id === s.workplaceId);
      const r = computePay(wp, s.date, s.start, s.end, s.breakMin, state.holidays);
      if (r) { totalPay += r.pay; totalMinutes += r.workedMinutes; }
    });
    const dow = new Date(dateStr + "T00:00:00").getDay();
    const classes = ["calendar-cell"];
    if (dow === 6) classes.push("sat");
    if (dow === 0 || state.holidays.includes(dateStr) || customHolidayApplies(dateStr, null)) classes.push("sun-holiday");
    if (dateStr === todayIso) classes.push("today");
    cellsHtml += `
      <div class="${classes.join(" ")}" data-date="${dateStr}">
        <div class="cal-day-num">${day}</div>
        <div class="cal-day-pay">${dayShifts.length > 0 ? yen(totalPay) : ""}</div>
        <div class="cal-day-hours">${dayShifts.length > 0 ? (totalMinutes / 60).toFixed(1) + "h" : ""}</div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="calendar-header">
      <button class="calendar-nav-btn" data-nav="prev">‹</button>
      <span class="calendar-month-label">${year}年${month + 1}月</span>
      <button class="calendar-nav-btn" data-nav="next">›</button>
    </div>
    <div class="calendar-grid">
      ${dowLabels.map((l) => `<div class="calendar-dow">${l}</div>`).join("")}
      ${cellsHtml}
    </div>
  `;

  container.querySelector('[data-nav="prev"]').onclick = () => { state.calendarMonthOffset--; renderAllCalendars(); };
  container.querySelector('[data-nav="next"]').onclick = () => { state.calendarMonthOffset++; renderAllCalendars(); };
  container.querySelectorAll("[data-date]").forEach((cell) => {
    cell.onclick = () => openDayModal(cell.dataset.date);
  });
}

function renderHistoryCalendar() { renderCalendarInto("history-calendar"); }
function renderHomeCalendar() { renderCalendarInto("home-calendar"); }
function renderAllCalendars() { renderHistoryCalendar(); renderHomeCalendar(); }

// ---------- day detail modal (calendar) ----------
function openDayModal(dateStr) {
  state.selectedDayDate = dateStr;
  document.getElementById("day-modal-title").textContent = fmtDate(dateStr);
  renderDayModalList();
  document.getElementById("day-modal").classList.remove("hidden");
  document.getElementById("day-modal-add").onclick = () => {
    closeDayModal();
    state.editingShiftId = null;
    state.prefillDate = dateStr;
    switchTab("add");
  };
}

function renderDayModalList() {
  const dateStr = state.selectedDayDate;
  const dayShifts = state.shifts.filter((s) => s.date === dateStr);
  const container = document.getElementById("day-modal-list");

  if (dayShifts.length === 0) {
    container.innerHTML = `<div class="day-empty-note">この日のシフトはまだありません</div>`;
    return;
  }

  container.innerHTML = dayShifts.map((s) => {
    const wp = state.workplaces.find((w) => w.id === s.workplaceId);
    const r = computePay(wp, s.date, s.start, s.end, s.breakMin, state.holidays);
    return `
      <div class="day-shift-item">
        <div class="day-shift-info">
          <div style="font-weight:600">${escapeHtml(wp ? wp.name : "―")}</div>
          <div style="color:#6C6C70">${s.start}〜${s.end} ・ ${r ? yen(r.pay) : "―"}</div>
        </div>
        <div class="day-shift-actions">
          <span class="icon-btn" data-day-edit="${s.id}">${ICON_EDIT}</span>
          <span class="icon-btn icon-btn-danger" data-day-delete="${s.id}">${ICON_TRASH}</span>
        </div>
      </div>
    `;
  }).join("");

  container.querySelectorAll("[data-day-edit]").forEach((el) => {
    el.onclick = () => {
      closeDayModal();
      state.editingShiftId = el.dataset.dayEdit;
      switchTab("add", true);
    };
  });
  container.querySelectorAll("[data-day-delete]").forEach((el) => {
    el.onclick = () => {
      showConfirm("このシフトを削除しますか？", () => {
        state.shifts = state.shifts.filter((s) => s.id !== el.dataset.dayDelete);
        save();
        renderDayModalList();
        renderAllCalendars();
      });
    };
  });
}

function closeDayModal() {
  state.selectedDayDate = null;
  document.getElementById("day-modal").classList.add("hidden");
}

// 新しくシフトを追加するときは、いつもカレンダーで日付を選ぶ形(1日でも複数日でもOK)。
// 編集のときだけ、1件用の入力画面になる。
function isAddMultiMode() {
  return !state.editingShiftId;
}

// ---------- ADD / EDIT SHIFT ----------
function renderAddScreen() {
  const editing = state.editingShiftId ? state.shifts.find((s) => s.id === state.editingShiftId) : null;
  document.getElementById("add-title").textContent = editing ? "シフトを編集" : "シフト追加";

  const fresh = state.addFresh && !editing;
  if (fresh) {
    // 開いた直後は、ホームで見ていた月を最初に表示する
    state.multiDates = new Set();
    multiCalendarOffset = state.calendarMonthOffset;
    // ホームの日付 → 「この日にシフトを追加」から来たときは、その日をあらかじめ選んでおく
    const pre = state.prefillDate;
    if (/^\d{4}-\d{2}-\d{2}$/.test(pre || "")) {
      const now = new Date();
      multiCalendarOffset = (Number(pre.slice(0, 4)) - now.getFullYear()) * 12 + (Number(pre.slice(5, 7)) - 1 - now.getMonth());
      state.multiDates = new Set([pre]);
    }
  }

  const isMulti = isAddMultiMode();
  document.getElementById("multi-date-fields").classList.toggle("hidden", !isMulti);
  document.getElementById("single-date-row").classList.toggle("hidden", isMulti);
  if (isMulti) renderMultiDatePicker();

  const startEl = document.getElementById("add-start");
  const endEl = document.getElementById("add-end");
  const breakEl = document.getElementById("add-break");
  const templateSelect = document.getElementById("add-template");

  const wpSelect = document.getElementById("add-workplace");
  const prevWp = fresh ? "" : wpSelect.value;
  wpSelect.innerHTML = `<option value="">選択してください</option>` +
    state.workplaces.map((w) => `<option value="${w.id}">${escapeHtml(w.name)}</option>`).join("");
  wpSelect.value = editing ? editing.workplaceId : (state.workplaces.some((w) => w.id === prevWp) ? prevWp : "");
  // 勤務先が1つだけなら、最初から選んでおく
  if (!editing && !wpSelect.value && state.workplaces.length === 1) wpSelect.value = state.workplaces[0].id;

  templateSelect.innerHTML = `<option value="">テンプレートを選択</option>` +
    state.templates.map((t) => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join("");
  templateSelect.classList.toggle("hidden", editing ? true : state.templates.length === 0);
  document.getElementById("template-row-label").classList.toggle("hidden", editing ? true : state.templates.length === 0);

  const dateField = document.getElementById("add-date");
  if (editing) dateField.value = editing.date;
  else if (state.prefillDate) { dateField.value = state.prefillDate; state.prefillDate = null; }
  else if (fresh || !dateField.value) dateField.value = todayStr();

  if (editing) {
    startEl.value = editing.start;
    endEl.value = editing.end;
    breakEl.value = editing.breakMin;
  } else if (fresh) {
    startEl.value = "";
    endEl.value = "";
    breakEl.value = "";
    templateSelect.value = "";
  }
  state.addFresh = false;

  templateSelect.onchange = () => {
    const t = state.templates.find((x) => x.id === templateSelect.value);
    if (!t) return;
    if (state.workplaces.some((w) => w.id === t.workplaceId)) wpSelect.value = t.workplaceId;
    startEl.value = t.start;
    endEl.value = t.end;
    updateAddResult();
  };

  [wpSelect, startEl, endEl, breakEl].forEach((el) => { el.oninput = updateAddResult; });
  dateField.oninput = updateAddResult;

  updateAddResult();

  document.getElementById("add-cancel").onclick = () => { state.editingShiftId = null; switchTab("home"); };

  document.getElementById("add-save").onclick = () => {
    if (isMulti) { saveMultiShifts(); return; }
    const shift = {
      id: editing ? editing.id : `s${Date.now()}`,
      workplaceId: wpSelect.value,
      date: dateField.value,
      start: document.getElementById("add-start").value,
      end: document.getElementById("add-end").value,
      breakMin: Number(document.getElementById("add-break").value) || 0,
    };
    if (editing) {
      state.shifts = state.shifts.map((s) => (s.id === shift.id ? shift : s));
    } else {
      state.shifts.push(shift);
    }
    save();
    state.editingShiftId = null;
    switchTab("home");
  };
}

function updateAddResult() {
  const wp = state.workplaces.find((w) => w.id === document.getElementById("add-workplace").value);
  const start = document.getElementById("add-start").value;
  const end = document.getElementById("add-end").value;
  const breakMin = Number(document.getElementById("add-break").value) || 0;
  const box = document.getElementById("add-result");
  const saveBtn = document.getElementById("add-save");
  saveBtn.textContent = "保存する";

  if (isAddMultiMode()) {
    const dates = [...state.multiDates].sort();
    // 保存できないときは、ボタン自体に「何が足りないか」を出す(上から順に: 日付 → 勤務先 → 時間)
    const setSaveLabel = (t) => { saveBtn.textContent = t; };
    setSaveLabel("保存する");
    if (dates.length === 0) {
      box.className = "result-card";
      box.innerHTML = `カレンダーから日付を選んでください`;
      saveBtn.disabled = true;
      setSaveLabel("日付を選んでください");
      return;
    }
    if (!wp) {
      box.className = "result-card";
      box.innerHTML = `勤務先を選んでください`;
      saveBtn.disabled = true;
      setSaveLabel("勤務先を選んでください");
      return;
    }
    if (!start || !end) {
      box.className = "result-card";
      box.innerHTML = `出勤・退勤時間を入力してください`;
      saveBtn.disabled = true;
      setSaveLabel("出勤・退勤時間を入力してください");
      return;
    }
    if (dates.length === 1) {
      // exactly one date selected: show it the same way the single-shift form would
      const result = computePay(wp, dates[0], start, end, breakMin, state.holidays);
      if (result) {
        box.className = "result-card has-value";
        box.innerHTML = `
          <div class="result-row"><span>実働時間</span><span style="font-weight:600">${fmtMin(result.workedMinutes)}</span></div>
          <div class="result-pay"><span>${fmtDate(dates[0])}の給与</span><span class="amount">${yen(result.pay)}</span></div>
          ${result.uncoveredMinutes > 0 ? `<div class="result-warn">⚠ ${fmtMin(result.uncoveredMinutes)}分は時給ルールが未設定です</div>` : ""}
        `;
        saveBtn.disabled = false;
      } else {
        box.className = "result-card";
        box.innerHTML = `出勤・退勤時間を入力してください`;
        saveBtn.disabled = true;
      }
      return;
    }
    let totalPay = 0;
    dates.forEach((d) => {
      const r = computePay(wp, d, start, end, breakMin, state.holidays);
      if (r) totalPay += r.pay;
    });
    box.className = "result-card has-value";
    box.innerHTML = `
      <div class="result-row"><span>選択した日数</span><span style="font-weight:600">${dates.length}日</span></div>
      <div class="result-pay"><span>合計の給与目安</span><span class="amount">${yen(totalPay)}</span></div>
    `;
    saveBtn.disabled = false;
    return;
  }

  const date = document.getElementById("add-date").value;
  const result = computePay(wp, date, start, end, breakMin, state.holidays);
  if (result) {
    box.className = "result-card has-value";
    box.innerHTML = `
      <div class="result-row"><span>実働時間</span><span style="font-weight:600">${fmtMin(result.workedMinutes)}</span></div>
      <div class="result-pay"><span>${fmtDate(date)}の給与</span><span class="amount">${yen(result.pay)}</span></div>
      ${result.uncoveredMinutes > 0 ? `<div class="result-warn">⚠ ${fmtMin(result.uncoveredMinutes)}分は時給ルールが未設定です</div>` : ""}
    `;
    saveBtn.disabled = false;
  } else {
    box.className = "result-card";
    box.innerHTML = `勤務先と出勤・退勤時間を入力してください`;
    saveBtn.disabled = true;
  }
}

// ---------- multi-date picker (add screen) ----------
let multiCalendarOffset = 0;

// 登録済みのシフトの「金額」と「勤務時間」を、カレンダーのマスにも表示する
// (どの日にもう入っているかを見ながら、追加する日を選べる)
function decorateMultiCalendar(box) {
  const byDate = {};
  state.shifts.forEach((s) => { (byDate[s.date] = byDate[s.date] || []).push(s); });
  box.querySelectorAll("[data-date]").forEach((cell) => {
    const list = byDate[cell.dataset.date];
    if (!list) return;
    let pay = 0, minutes = 0;
    list.forEach((s) => {
      const wp = state.workplaces.find((w) => w.id === s.workplaceId);
      const r = computePay(wp, s.date, s.start, s.end, s.breakMin, state.holidays);
      if (r) { pay += r.pay; minutes += r.workedMinutes; }
    });
    const payEl = cell.querySelector(".cal-day-pay");
    const hourEl = cell.querySelector(".cal-day-hours");
    if (payEl) payEl.textContent = yen(pay);
    if (hourEl) hourEl.textContent = (minutes / 60).toFixed(1) + "h";
    cell.classList.add("has-shift");
  });
}

function renderMultiDatePicker() {
  const container = document.getElementById("multi-calendar");
  const base = new Date();
  base.setDate(1);
  base.setMonth(base.getMonth() + multiCalendarOffset);
  const year = base.getFullYear();
  const month = base.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayIso = todayStr();
  const dowLabels = ["日", "月", "火", "水", "木", "金", "土"];

  let cellsHtml = "";
  for (let i = 0; i < firstDow; i++) cellsHtml += `<div class="calendar-cell empty"></div>`;
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const dow = new Date(dateStr + "T00:00:00").getDay();
    const classes = ["calendar-cell"];
    if (dow === 6) classes.push("sat");
    if (dow === 0 || state.holidays.includes(dateStr) || customHolidayApplies(dateStr, null)) classes.push("sun-holiday");
    if (dateStr === todayIso) classes.push("today");
    if (state.multiDates.has(dateStr)) classes.push("selected");
    cellsHtml += `
      <div class="${classes.join(" ")}" data-date="${dateStr}">
        <div class="cal-day-num">${day}</div>
        <div class="cal-day-pay"></div>
        <div class="cal-day-hours"></div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="calendar-header">
      <button class="calendar-nav-btn" data-nav="prev">‹</button>
      <span class="calendar-month-label">${year}年${month + 1}月</span>
      <button class="calendar-nav-btn" data-nav="next">›</button>
    </div>
    <div class="calendar-grid">
      ${dowLabels.map((l) => `<div class="calendar-dow">${l}</div>`).join("")}
      ${cellsHtml}
    </div>
  `;

  decorateMultiCalendar(container);
  state.calendarMonthOffset = multiCalendarOffset; // 追加画面で動かした月を、ホームにも反映

  container.querySelector('[data-nav="prev"]').onclick = () => { multiCalendarOffset--; renderMultiDatePicker(); };
  container.querySelector('[data-nav="next"]').onclick = () => { multiCalendarOffset++; renderMultiDatePicker(); };
  container.querySelectorAll("[data-date]").forEach((cell) => {
    cell.onclick = () => {
      const d = cell.dataset.date;
      if (state.multiDates.has(d)) state.multiDates.delete(d);
      else state.multiDates.add(d);
      renderMultiDatePicker();
      updateAddResult();
    };
  });
}

function saveMultiShifts() {
  const workplaceId = document.getElementById("add-workplace").value;
  const start = document.getElementById("add-start").value;
  const end = document.getElementById("add-end").value;
  const breakMin = Number(document.getElementById("add-break").value) || 0;
  const dates = [...state.multiDates];
  if (!workplaceId || !start || !end || dates.length === 0) return;

  const existingSet = new Set(state.shifts.filter((s) => s.workplaceId === workplaceId).map((s) => s.date));
  const toAdd = dates.filter((d) => !existingSet.has(d));

  if (toAdd.length === 0) {
    showNotice("選択した日付はすべて既に登録されています");
    return;
  }

  toAdd.forEach((d, i) => {
    state.shifts.push({ id: `s${Date.now()}_${i}`, workplaceId, date: d, start, end, breakMin });
  });
  save();
  state.multiDates = new Set();
  switchTab("home");
}

// ---------- WORKPLACES ----------
function renderWorkplaces() {
  const container = document.getElementById("workplace-list");
  container.innerHTML = state.workplaces.map((w) => `
    <div class="workplace-card" data-open="${w.id}">
      <div>
        <div class="workplace-name">${escapeHtml(w.name)}</div>
        <div class="workplace-meta">給料日: ${formatDateRule(w.paydayType || "fixed", w.payday)} ・ 締め日: ${formatDateRule(w.closingType || "fixed", w.closingDay)}</div>
        <div class="workplace-meta">時給ルール ${w.rates.length}件</div>
      </div>
      <div class="workplace-card-right">
        <span class="icon-btn" data-edit-workplace="${w.id}">${ICON_EDIT}</span>
        <span class="chevron">›</span>
      </div>
    </div>
  `).join("");

  container.querySelectorAll("[data-edit-workplace]").forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      openWorkplaceModal(state.workplaces.find((w) => w.id === el.dataset.editWorkplace));
    };
  });

  container.querySelectorAll("[data-open]").forEach((el) => {
    el.onclick = () => { state.activeWorkplaceId = el.dataset.open; switchTab("rates"); };
  });

  document.getElementById("workplace-add-btn").onclick = () => {
    const id = `w${Date.now()}`;
    const newWorkplace = { id, name: "新しい勤務先", paydayType: "fixed", payday: 25, closingType: "fixed", closingDay: 20, rates: [] };
    state.workplaces.push(newWorkplace);
    save();
    state.activeWorkplaceId = id;
    switchTab("rates");
    openWorkplaceModal(newWorkplace);
  };
}

// ---------- RATE RULES ----------
function renderRates() {
  const wp = state.workplaces.find((w) => w.id === state.activeWorkplaceId);
  if (!wp) { switchTab("workplaces"); return; }

  document.getElementById("rates-title").textContent = `${wp.name} の時給ルール`;
  document.getElementById("rates-back").onclick = () => switchTab("workplaces");
  document.getElementById("rates-edit-workplace").onclick = () => openWorkplaceModal(wp);

  const overlapping = findOverlaps(wp.rates);
  const groups = [{ key: "weekday", label: weekdayGroupLabel() }, { key: "holiday", label: holidayGroupLabel() }];

  const groupsHtml = groups.map((g) => {
    const rows = wp.rates.filter((r) => r.dayType === g.key);
    const rowsHtml = rows.length === 0
      ? `<div class="rate-empty">ルールが未設定です</div>`
      : rows.map((r) => `
          <div class="rate-group-row ${overlapping.has(r.id) ? "overlap" : ""}" data-edit-rate="${r.id}">
            <div>
              <div class="rate-time">${r.start}〜${r.end}</div>
              ${overlapping.has(r.id) ? `<div class="rate-warn">⚠ 時間帯が重複しています</div>` : ""}
            </div>
            <div class="rate-right">
              <span class="rate-wage">${yen(r.wage)}</span>
              <span class="icon-btn icon-btn-danger" data-delete-rate="${r.id}">${ICON_TRASH}</span>
            </div>
          </div>
        `).join("");
    return `<div class="section-label">${g.label}</div><div class="list-pad"><div class="card">${rowsHtml}</div></div>`;
  }).join("");

  document.getElementById("rates-content").innerHTML = `
    ${groupsHtml}
    <button class="rate-add-btn" id="rate-add-btn">＋ ルールを追加</button>
  `;

  document.querySelectorAll("[data-edit-rate]").forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest("[data-delete-rate]")) return;
      openRateModal(wp.rates.find((r) => r.id === el.dataset.editRate));
    };
  });
  document.querySelectorAll("[data-delete-rate]").forEach((el) => {
    el.onclick = () => {
      showConfirm("この時給ルールを削除しますか？", () => {
        wp.rates = wp.rates.filter((r) => r.id !== el.dataset.deleteRate);
        save();
        renderRates();
      });
    };
  });
  document.getElementById("rate-add-btn").onclick = () => {
    openRateModal({ id: `r${Date.now()}`, dayType: "weekday", start: "09:00", end: "17:00", wage: 1200 });
  };
}

function openRateModal(rate) {
  state.editingRate = { ...rate };
  document.getElementById("rate-modal").classList.remove("hidden");
  document.getElementById("modal-start").value = rate.start;
  document.getElementById("modal-end").value = rate.end;
  document.getElementById("modal-wage").value = rate.wage;
  setDayTypeButton(rate.dayType);
}

function setDayTypeButton(dayType) {
  state.editingRate.dayType = dayType;
  document.getElementById("daytype-weekday").textContent = weekdayGroupLabel();
  document.getElementById("daytype-holiday").textContent = holidayGroupLabel();
  document.getElementById("daytype-weekday").classList.toggle("active", dayType === "weekday");
  document.getElementById("daytype-holiday").classList.toggle("active", dayType === "holiday");
}

function closeRateModal() {
  state.editingRate = null;
  document.getElementById("rate-modal").classList.add("hidden");
}

// ---------- WORKPLACE EDIT MODAL ----------
function setDateRuleType(segmentId, inputId, type) {
  document.querySelectorAll(`#${segmentId} .segment-btn`).forEach((b) => {
    b.classList.toggle("active", b.dataset.type === type);
  });
  document.getElementById(inputId).classList.toggle("hidden", type !== "fixed");
}

function wireDateRuleSegment(segmentId, inputId) {
  document.querySelectorAll(`#${segmentId} .segment-btn`).forEach((btn) => {
    btn.onclick = () => setDateRuleType(segmentId, inputId, btn.dataset.type);
  });
}

function openWorkplaceModal(workplace) {
  state.editingWorkplaceId = workplace.id;
  document.getElementById("wp-modal-name").value = workplace.name;

  document.getElementById("wp-modal-closing").value = workplace.closingDay;
  setDateRuleType("wp-modal-closing-type", "wp-modal-closing", workplace.closingType || "fixed");

  document.getElementById("wp-modal-payday").value = workplace.payday;
  setDateRuleType("wp-modal-payday-type", "wp-modal-payday", workplace.paydayType || "fixed");

  document.getElementById("workplace-modal").classList.remove("hidden");
}

function closeWorkplaceModal() {
  state.editingWorkplaceId = null;
  document.getElementById("workplace-modal").classList.add("hidden");
}

// day-config helpers: resolve "fixed"/"endOfMonth"/"lastWeekday" into an actual date for a given month,
// and format one for display. month is 0-indexed (JS Date convention).
function resolveDateRule(type, day, year, month) {
  const lastDate = new Date(year, month + 1, 0); // last calendar day of the month
  if (type === "endOfMonth") return lastDate;
  if (type === "lastWeekday") {
    const d = new Date(lastDate);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return d;
  }
  return new Date(year, month, Math.min(Number(day) || 1, lastDate.getDate()));
}
function formatDateRule(type, day) {
  if (type === "endOfMonth") return "月末";
  if (type === "lastWeekday") return "月末最後の平日";
  return `${day}日`;
}
function fmtDateObj(d) {
  return `${d.getMonth() + 1}月${d.getDate()}日(${DOW_LABELS[d.getDay()]})`;
}
function stripTime(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// For a workplace, finds the next upcoming payday and the shift period (closing-to-closing) it covers.
function getNextPayout(workplace, today) {
  const closingFor = (y, m) => resolveDateRule(workplace.closingType || "fixed", workplace.closingDay, y, m);
  const paydayFor = (y, m) => resolveDateRule(workplace.paydayType || "fixed", workplace.payday, y, m);
  const todayStripped = stripTime(today);

  const candidates = [];
  for (let offset = -1; offset <= 2; offset++) {
    const base = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    const y = base.getFullYear(), m = base.getMonth();
    const close = closingFor(y, m);
    const sameMonthPayday = paydayFor(y, m);
    let payday;
    if (sameMonthPayday > close) {
      payday = sameMonthPayday;
    } else {
      const next = new Date(y, m + 1, 1);
      payday = paydayFor(next.getFullYear(), next.getMonth());
    }
    const prev = new Date(y, m - 1, 1);
    const periodStart = new Date(closingFor(prev.getFullYear(), prev.getMonth()));
    periodStart.setDate(periodStart.getDate() + 1);
    candidates.push({ payday: stripTime(payday), periodStart: stripTime(periodStart), periodEnd: stripTime(close) });
  }
  const upcoming = candidates.filter((c) => c.payday >= todayStripped).sort((a, b) => a.payday - b.payday);
  return upcoming[0] || null;
}

// ---------- SETTINGS ----------
function renderSettings() {
  const goalEl = document.getElementById("settings-goal");
  goalEl.value = state.monthlyGoal > 0 ? state.monthlyGoal : "";
  goalEl.placeholder = "未設定(例: 80000)";
  goalEl.oninput = (e) => {
    state.monthlyGoal = Number(e.target.value) || 0;
    save();
    if (state.monthlyGoal > 0) saveMeta({ guideGoalSet: true }); // 初回ガイド「月の目標」を完了にする
  };
  renderHolidayList();
  document.getElementById("holiday-add-btn").onclick = () => {
    const dateEl = document.getElementById("holiday-input");
    const nameEl = document.getElementById("holiday-name");
    const msg = document.getElementById("holiday-msg");
    const say = (text) => { msg.textContent = text; msg.classList.toggle("hidden", !text); };
    const val = dateEl.value;
    const endEl = document.getElementById("holiday-end");
    const endVal = endEl.value && endEl.value !== val ? endEl.value : "";
    say("");
    if (!val) { say("開始日を選んでください。"); return; }
    if (endVal && endVal < val) { say("終了日は、開始日より後の日にしてください。"); return; }
    if (endVal && (new Date(endVal) - new Date(val)) / 86400000 > 60) { say("期間は、60日以内にしてください。"); return; }
    if (!endVal && japanHolidayName(val)) { say("その日は国の祝日なので、自動で休日になります。"); return; }
    const wpIds = state.workplaces.filter((w) => holidayTargets.has(w.id)).map((w) => w.id);
    const key = (ids) => [...ids].sort().join(",");
    if (state.customHolidays.some((h) => h.id !== editingHolidayId && h.date === val && (h.endDate || "") === endVal && key(h.wpIds) === key(wpIds))) { say("同じ日・同じ勤務先で、すでに追加されています。"); return; }
    const entry = { id: editingHolidayId || `h_${Date.now()}`, date: val, endDate: endVal, name: nameEl.value.trim().slice(0, 20), wpIds };
    if (editingHolidayId) state.customHolidays = state.customHolidays.map((h) => (h.id === editingHolidayId ? entry : h));
    else state.customHolidays.push(entry);
    state.customHolidays.sort((a, b) => a.date.localeCompare(b.date));
    save();
    closeHolidayModal();
    renderHolidayList();
  };
  document.getElementById("holiday-open-btn").onclick = () => openHolidayModal();
  document.getElementById("holiday-modal-close").onclick = closeHolidayModal;
  renderDowGroupPicker();
  renderTemplateList();
}

function renderDowGroupPicker() {
  const picker = document.getElementById("dow-group-picker");
  picker.innerHTML = [0, 1, 2, 3, 4, 5, 6].map((dow) => `
    <button class="weekday-btn ${state.holidayWeekdays.has(dow) ? "active" : ""}" data-dow-group="${dow}">${DOW_LABELS[dow]}</button>
  `).join("");
  picker.querySelectorAll("[data-dow-group]").forEach((btn) => {
    btn.onclick = () => {
      const dow = Number(btn.dataset.dowGroup);
      if (state.holidayWeekdays.has(dow)) state.holidayWeekdays.delete(dow);
      else state.holidayWeekdays.add(dow);
      save();
      renderDowGroupPicker();
      renderTemplateList(); // summaries reference the group, so refresh alongside it
    };
  });
  document.getElementById("dow-group-summary").textContent =
    `平日: ${weekdayGroupLabel()} ／ 休日: ${holidayGroupLabel()}`;
}


// 追加する独自の休日の、対象の勤務先(空 = すべての勤務先)
const holidayTargets = new Set();

function holidayTargetLabel(h) {
  if (!h.wpIds.length) return "すべての勤務先";
  const names = h.wpIds.map((id) => (state.workplaces.find((w) => w.id === id) || {}).name).filter(Boolean);
  return names.length ? names.map(escapeHtml).join("・") : "対象の勤務先がありません";
}

function holidayRowHtml(h) {
  return `
    <div class="holiday-row">
      <div class="holiday-main">
        <span>${h.date}${h.endDate ? ` 〜 ${h.endDate}` : ""}${h.name ? `<span class="holiday-name">${escapeHtml(h.name)}</span>` : ""}</span>
        <span class="holiday-target">${holidayTargetLabel(h)}</span>
      </div>
      <span class="icon-btn" data-edit-holiday="${h.id}" aria-label="編集">${ICON_EDIT}</span>
      <span class="icon-btn icon-btn-danger" data-del-holiday="${h.id}">${ICON_TRASH}</span>
    </div>
  `;
}

// 対象の勤務先を選ぶボタン(勤務先が2つ以上あるときだけ表示)
function renderHolidayTargets() {
  const wrap = document.getElementById("holiday-target-wrap");
  const box = document.getElementById("holiday-targets");
  [...holidayTargets].forEach((id) => { if (!state.workplaces.some((w) => w.id === id)) holidayTargets.delete(id); });
  wrap.classList.toggle("hidden", state.workplaces.length < 2);
  if (state.workplaces.length < 2) { holidayTargets.clear(); return; }
  box.innerHTML =
    `<button type="button" class="weekday-btn ${holidayTargets.size === 0 ? "active" : ""}" data-target-all>すべて</button>` +
    state.workplaces.map((w) => `<button type="button" class="weekday-btn ${holidayTargets.has(w.id) ? "active" : ""}" data-target="${w.id}">${escapeHtml(w.name)}</button>`).join("");
  box.querySelector("[data-target-all]").onclick = () => { holidayTargets.clear(); renderHolidayTargets(); };
  box.querySelectorAll("[data-target]").forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.target;
      if (holidayTargets.has(id)) holidayTargets.delete(id); else holidayTargets.add(id);
      renderHolidayTargets();
    };
  });
}

// 「独自の休日を追加」の入力画面(開くたびに、空の状態から始める)
let editingHolidayId = null;
function openHolidayModal(editId) {
  const h = typeof editId === "string" ? state.customHolidays.find((x) => x.id === editId) : null;
  editingHolidayId = h ? h.id : null;
  document.getElementById("holiday-name").value = h ? h.name || "" : "";
  document.getElementById("holiday-input").value = h ? h.date : "";
  document.getElementById("holiday-end").value = h ? h.endDate || "" : "";
  document.getElementById("holiday-modal-title").textContent = h ? "独自の休日を編集" : "独自の休日を追加";
  document.getElementById("holiday-add-btn").textContent = h ? "保存" : "追加";
  const msg = document.getElementById("holiday-msg");
  msg.textContent = ""; msg.classList.add("hidden");
  holidayTargets.clear();
  if (h) h.wpIds.forEach((id) => holidayTargets.add(id));
  renderHolidayTargets();
  document.getElementById("holiday-modal").classList.remove("hidden");
}
function closeHolidayModal() {
  document.getElementById("holiday-modal").classList.add("hidden");
}

function renderHolidayList() {
  const container = document.getElementById("holiday-list");
  renderHolidayTargets();
  // 国の祝日はアプリが管理するため、ここには「自分で追加した日」だけを表示する
  if (state.customHolidays.length === 0) {
    container.innerHTML = `<div class="rate-empty">追加した日はありません</div>`;
    return;
  }
  container.innerHTML = state.customHolidays.map(holidayRowHtml).join("");
  container.querySelectorAll("[data-edit-holiday]").forEach((el) => {
    el.onclick = () => openHolidayModal(el.dataset.editHoliday);
  });
  container.querySelectorAll("[data-del-holiday]").forEach((el) => {
    el.onclick = () => {
      const h = state.customHolidays.find((x) => x.id === el.dataset.delHoliday);
      const label = h && h.name ? `「${h.name}」` : "この休日";
      showConfirm(`${label}を削除しますか？`, () => {
        state.customHolidays = state.customHolidays.filter((x) => x.id !== el.dataset.delHoliday);
        save();
        renderHolidayList();
      });
    };
  });
}

// ---------- TEMPLATES (勤務先 + 開始/終了 time, managed from Settings) ----------
const DOW_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

function renderTemplateList() {
  const container = document.getElementById("template-list");
  if (state.templates.length === 0) {
    container.innerHTML = `<div class="rate-empty">テンプレートが登録されていません</div>`;
  } else {
    container.innerHTML = state.templates.map((t) => {
      const wp = state.workplaces.find((w) => w.id === t.workplaceId);
      return `
        <div class="day-shift-item">
          <div class="day-shift-info">
            <div style="font-weight:600">${escapeHtml(t.name)}</div>
            <div style="color:#6C6C70">${wp ? escapeHtml(wp.name) : "―"} ・ ${t.start}〜${t.end}</div>
          </div>
          <div class="day-shift-actions">
            <span class="icon-btn" data-tmpl-edit="${t.id}">${ICON_EDIT}</span>
            <span class="icon-btn icon-btn-danger" data-tmpl-delete="${t.id}">${ICON_TRASH}</span>
          </div>
        </div>
      `;
    }).join("");
  }

  container.querySelectorAll("[data-tmpl-edit]").forEach((el) => {
    el.onclick = () => openTemplateModal(state.templates.find((t) => t.id === el.dataset.tmplEdit));
  });
  container.querySelectorAll("[data-tmpl-delete]").forEach((el) => {
    el.onclick = () => {
      showConfirm("このテンプレートを削除しますか？", () => {
        state.templates = state.templates.filter((t) => t.id !== el.dataset.tmplDelete);
        save();
        renderTemplateList();
      });
    };
  });
}

function openTemplateModal(template) {
  state.editingTemplateId = template ? template.id : null;
  document.getElementById("template-modal-title").textContent = template ? "テンプレートを編集" : "テンプレートを追加";
  document.getElementById("tmpl-modal-name").value = template ? template.name : "";
  const wpSelect = document.getElementById("tmpl-modal-workplace");
  wpSelect.innerHTML = state.workplaces.map((w) => `<option value="${w.id}">${escapeHtml(w.name)}</option>`).join("");
  wpSelect.value = template ? template.workplaceId : (state.workplaces[0] ? state.workplaces[0].id : "");
  document.getElementById("tmpl-modal-start").value = template ? template.start : "09:00";
  document.getElementById("tmpl-modal-end").value = template ? template.end : "17:00";
  document.getElementById("template-modal").classList.remove("hidden");
}

function closeTemplateModal() {
  state.editingTemplateId = null;
  document.getElementById("template-modal").classList.add("hidden");
}

// ---------- utils ----------
const ICON_EDIT = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3"/><path d="M13.5 6.5l4 4"/></svg>';
const ICON_TRASH = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7h15M9.5 7V4.5h5V7"/><path d="M6.5 7l.8 12.2a1 1 0 0 0 1 .8h7.4a1 1 0 0 0 1-.8L17.5 7"/><path d="M10 11v6M14 11v6"/></svg>';
const ICON_CHEVRON_DOWN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';

// 書いた文章をそのまま安全に表示する(HTMLとして解釈させない)。属性の中でも使える
function esc(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// custom confirm/notice modal - replaces native confirm()/alert(), which are unreliable
// in some mobile browser contexts (installed PWAs, in-app browsers, etc.)
function showConfirm(message, onConfirm, options = {}) {
  document.getElementById("confirm-modal-title").textContent = options.title || (onConfirm ? "確認" : "お知らせ");
  document.getElementById("confirm-modal-message").textContent = message;
  const okBtn = document.getElementById("confirm-modal-ok");
  const cancelBtn = document.getElementById("confirm-modal-cancel");
  const row = cancelBtn.parentElement;
  const okOnly = !onConfirm;
  row.classList.toggle("ok-only", okOnly);
  okBtn.textContent = options.okLabel || (okOnly ? "OK" : "削除する");
  // 削除の確認(ボタン名が「削除する」)は、安全側の「キャンセル」を目立たせ、「元に戻せません。」も添える
  const danger = !okOnly && okBtn.textContent === "削除する";
  row.classList.toggle("is-danger", danger);
  document.getElementById("confirm-modal-warn").classList.toggle("hidden", !danger);
  const modal = document.getElementById("confirm-modal");
  modal.classList.remove("hidden");
  const close = () => modal.classList.add("hidden");
  okBtn.onclick = () => { close(); if (onConfirm) onConfirm(); };
  cancelBtn.onclick = close;
}
function showNotice(message) {
  showConfirm(message, null);
}

// ---------- 数字の見せ方 ----------
// 金額は「¥」を小さく、数字を大きく / 時間や日数は、数字を太く、単位を小さく
function yenBig(n) {
  return `<span class="amt"><span class="amt-yen">¥</span>${Math.round(n).toLocaleString()}</span>`;
}
function numUnit(value, unit) {
  return `<b class="hm-n">${value}</b><span class="hm-u">${unit}</span>`;
}

// ---------- 小さな記録(wage_meta): 免責の同意・バックアップ日・ガイド・お知らせの既読など ----------
// それぞれの機能が、自分の項目だけを書き換えます
const LS_META = "wage_meta";
function loadMeta() {
  try { return JSON.parse(localStorage.getItem(LS_META)) || {}; } catch (e) { return {}; }
}
function saveMeta(patch) {
  try { localStorage.setItem(LS_META, JSON.stringify({ ...loadMeta(), ...patch })); } catch (e) {}
}

// ---------- init ----------
function init() {
  load();

  document.querySelectorAll(".tab-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.getElementById("daytype-weekday").onclick = () => setDayTypeButton("weekday");
  document.getElementById("daytype-holiday").onclick = () => setDayTypeButton("holiday");
  document.getElementById("modal-close").onclick = closeRateModal;
  document.getElementById("modal-save").onclick = () => {
    const wp = state.workplaces.find((w) => w.id === state.activeWorkplaceId);
    const updated = {
      id: state.editingRate.id,
      dayType: state.editingRate.dayType,
      start: document.getElementById("modal-start").value,
      end: document.getElementById("modal-end").value,
      wage: Number(document.getElementById("modal-wage").value) || 0,
    };
    const exists = wp.rates.find((r) => r.id === updated.id);
    wp.rates = exists ? wp.rates.map((r) => (r.id === updated.id ? updated : r)) : [...wp.rates, updated];
    save();
    closeRateModal();
    renderRates();
  };

  document.getElementById("wp-modal-close").onclick = closeWorkplaceModal;
  wireDateRuleSegment("wp-modal-closing-type", "wp-modal-closing");
  wireDateRuleSegment("wp-modal-payday-type", "wp-modal-payday");
  document.getElementById("wp-modal-save").onclick = () => {
    const name = document.getElementById("wp-modal-name").value.trim();
    if (!name) { showNotice("勤務先名を入力してください"); return; }
    const wp = state.workplaces.find((w) => w.id === state.editingWorkplaceId);
    wp.name = name;
    wp.closingType = document.querySelector("#wp-modal-closing-type .segment-btn.active")?.dataset.type || "fixed";
    wp.closingDay = Number(document.getElementById("wp-modal-closing").value) || wp.closingDay;
    wp.paydayType = document.querySelector("#wp-modal-payday-type .segment-btn.active")?.dataset.type || "fixed";
    wp.payday = Number(document.getElementById("wp-modal-payday").value) || wp.payday;
    save();
    closeWorkplaceModal();
    renderWorkplaces();
    if (state.tab === "rates") renderRates();
    renderHome();
  };

  document.querySelectorAll("#history-view-segment .segment-btn").forEach((btn) => {
    btn.onclick = () => { state.historyView = btn.dataset.view; renderHistory(); };
  });
  document.getElementById("day-modal-close").onclick = closeDayModal;

  document.getElementById("template-add-btn").onclick = () => openTemplateModal(null);
  document.getElementById("tmpl-modal-close").onclick = closeTemplateModal;
  document.getElementById("tmpl-modal-save").onclick = () => {
    const name = document.getElementById("tmpl-modal-name").value.trim();
    const workplaceId = document.getElementById("tmpl-modal-workplace").value;
    const start = document.getElementById("tmpl-modal-start").value;
    const end = document.getElementById("tmpl-modal-end").value;
    if (!name) { showNotice("テンプレート名を入力してください"); return; }
    if (!workplaceId) { showNotice("勤務先を選択してください"); return; }
    const entry = { id: state.editingTemplateId || `tmpl${Date.now()}`, name, workplaceId, start, end };
    const exists = state.templates.find((t) => t.id === entry.id);
    state.templates = exists ? state.templates.map((t) => (t.id === entry.id ? entry : t)) : [...state.templates, entry];
    save();
    closeTemplateModal();
    renderTemplateList();
  };

  let touchStartX = null, touchStartY = null;
  const homeContent = document.getElementById("home-content");
  homeContent.addEventListener("touchstart", (e) => {
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  }, { passive: true });
  homeContent.addEventListener("touchend", (e) => {
    if (touchStartX === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    touchStartX = null;
    if (Math.abs(dx) < 35 || Math.abs(dx) < Math.abs(dy)) return; // ignore short or mostly-vertical swipes
    if (dx < 0 && homeMonthOffset < 1) { homeMonthOffset = 1; state.calendarMonthOffset = homeMonthOffset; renderHome(); }
    else if (dx > 0 && homeMonthOffset > 0) { homeMonthOffset = 0; state.calendarMonthOffset = homeMonthOffset; renderHome(); }
  }, { passive: true });
  homeContent.addEventListener("touchcancel", () => { touchStartX = null; }, { passive: true });

  document.querySelectorAll(".stepper button").forEach((btn) => {
    btn.onclick = () => {
      const input = document.getElementById("add-break");
      input.value = Math.max(0, (Number(input.value) || 0) + Number(btn.dataset.step));
      input.dispatchEvent(new Event("input"));
    };
  });

  // ポップアップが開いたら、中身を一番上から表示する
  document.querySelectorAll(".modal-overlay").forEach((overlay) => {
    new MutationObserver(() => {
      if (overlay.classList.contains("hidden")) return;
      const modal = overlay.querySelector(".modal");
      if (modal) modal.scrollTop = 0;
    }).observe(overlay, { attributes: true, attributeFilter: ["class"] });
  });

  // 勤務の開始・終了時刻を選ぶとき、ダイヤルを「いまの時刻の00分」から始める(例: 12:39 → 12:00)
  ["add-start", "add-end"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const prefill = () => {
      if (el.value) return;
      el.value = `${String(new Date().getHours()).padStart(2, "0")}:00`;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    el.addEventListener("pointerdown", prefill);
    el.addEventListener("focus", prefill);
  });

  switchTab(restoreTab());
}

document.addEventListener("DOMContentLoaded", init);