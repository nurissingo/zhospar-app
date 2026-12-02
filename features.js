/* Zhospar extra features — same interval-scheduling family */
(function (global) {
  function overlaps(a, b) {
    return !(a.end <= b.start || b.end <= a.start);
  }

  function sortByEnd(list) {
    return list.slice().sort((a, b) => (a.end !== b.end ? a.end - b.end : a.start - b.start));
  }

  /** Classic greedy: max number of non-overlapping intervals */
  function scheduleMax(list) {
    const sorted = sortByEnd(list);
    const selected = [];
    let lastEnd = -Infinity;
    for (const t of sorted) {
      if (t.start >= lastEnd) {
        selected.push(t);
        lastEnd = t.end;
      }
    }
    return selected;
  }

  /** Prefer higher priority first (forced if they don't conflict), then fill gaps with greedy */
  function scheduleWithPriority(list) {
    const forced = sortByEnd(list.filter((t) => t.priority));
    const selected = [];
    let lastEnd = -Infinity;
    for (const t of forced) {
      if (t.start >= lastEnd) {
        selected.push(t);
        lastEnd = t.end;
      }
    }
    // Rebuild by merging: take all priority that don't overlap each other, then greedy rest in free sense
    const priOk = [];
    lastEnd = -Infinity;
    for (const t of sortByEnd(list.filter((t) => t.priority))) {
      if (t.start >= lastEnd) {
        priOk.push(t);
        lastEnd = t.end;
      }
    }
    const priIds = new Set(priOk.map((t) => t.id));
    const rest = list.filter((t) => !priIds.has(t.id));
    const combined = priOk.slice();
    for (const t of sortByEnd(rest)) {
      if (combined.every((s) => !overlaps(s, t))) combined.push(t);
    }
    return sortByEnd(combined);
  }

  /** Variant: among greedy-by-end result is default; "earliest finish" = same; "densest" = max count then min total idle */
  function scheduleVariant(list, mode) {
    if (mode === "priority") return scheduleWithPriority(list);
    if (mode === "weight") return scheduleWeighted(list);
    return scheduleMax(list);
  }

  /** Weighted interval scheduling DP — maximize sum of weights (default weight = duration) */
  function scheduleWeighted(list) {
    if (!list.length) return [];
    const sorted = sortByEnd(list);
    const n = sorted.length;
    const p = new Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      for (let j = i - 1; j >= 0; j--) {
        if (sorted[j].end <= sorted[i].start) {
          p[i] = j;
          break;
        }
      }
    }
    const w = (t) => (t.weight != null ? Number(t.weight) : Math.max(0.1, t.end - t.start));
    const dp = new Array(n).fill(0);
    const take = new Array(n).fill(false);
    for (let i = 0; i < n; i++) {
      const withI = w(sorted[i]) + (p[i] >= 0 ? dp[p[i]] : 0);
      const without = i > 0 ? dp[i - 1] : 0;
      if (withI > without) {
        dp[i] = withI;
        take[i] = true;
      } else {
        dp[i] = without;
        take[i] = false;
      }
    }
    const selected = [];
    for (let i = n - 1; i >= 0; ) {
      if (take[i]) {
        selected.push(sorted[i]);
        i = p[i];
      } else {
        i--;
      }
    }
    return selected.reverse();
  }

  /** Free gaps in [dayStart, dayEnd) after selected tasks */
  function freeGaps(selected, dayStart, dayEnd) {
    const s = dayStart == null ? 7 : dayStart;
    const e = dayEnd == null ? 22 : dayEnd;
    const sorted = sortByEnd(selected);
    const gaps = [];
    let cursor = s;
    for (const t of sorted) {
      if (t.start > cursor) gaps.push({ start: cursor, end: t.start });
      cursor = Math.max(cursor, t.end);
    }
    if (cursor < e) gaps.push({ start: cursor, end: e });
    return gaps.filter((g) => g.end - g.start >= 0.25);
  }

  /** Why each rejected task was skipped */
  function explainConflicts(all, selected) {
    const sel = selected || scheduleMax(all);
    const selIds = new Set(sel.map((t) => t.id));
    const explanations = [];
    for (const t of all) {
      if (selIds.has(t.id)) {
        explanations.push({ task: t, status: "kept", reason: "selected" });
        continue;
      }
      const blockers = sel.filter((s) => overlaps(s, t));
      explanations.push({
        task: t,
        status: "skipped",
        reason: "conflict",
        blockers,
      });
    }
    return explanations;
  }

  /** Multi-day projects: {id,title,start,end} where start/end are day offsets or date keys as numbers */
  function scheduleProjects(projects) {
    return scheduleMax(projects);
  }

  /** Room booking: conflict if same room OR same person overlaps */
  function bookingConflicts(a, b) {
    if (!overlaps(a, b)) return false;
    return a.room === b.room || a.person === b.person;
  }

  function scheduleBookings(list) {
    const sorted = sortByEnd(list);
    const selected = [];
    for (const b of sorted) {
      if (selected.every((s) => !bookingConflicts(s, b))) selected.push(b);
    }
    return selected;
  }

  function explainBookingConflicts(all, selected) {
    const sel = selected || scheduleBookings(all);
    const selIds = new Set(sel.map((t) => t.id));
    const out = [];
    for (const b of all) {
      if (selIds.has(b.id)) {
        out.push({ booking: b, status: "kept" });
        continue;
      }
      const blockers = sel.filter((s) => bookingConflicts(s, b));
      const reasons = [];
      blockers.forEach((s) => {
        if (s.room === b.room) reasons.push("room:" + s.title);
        if (s.person === b.person) reasons.push("person:" + s.title);
      });
      out.push({ booking: b, status: "skipped", blockers, reasons });
    }
    return out;
  }

  function weekDates(anchor) {
    const d = anchor ? new Date(anchor) : new Date();
    const day = (d.getDay() + 6) % 7; // Mon=0
    const monday = new Date(d);
    monday.setDate(d.getDate() - day);
    monday.setHours(12, 0, 0, 0);
    const days = [];
    for (let i = 0; i < 7; i++) {
      const x = new Date(monday);
      x.setDate(monday.getDate() + i);
      days.push(x);
    }
    return days;
  }

  function dateKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  const TEMPLATES = {
    study: [
      { title: "Дәріс", start: 9, end: 11 },
      { title: "Практика", start: 11.5, end: 13 },
      { title: "Түскі ас", start: 13, end: 14 },
      { title: "Кітапхана", start: 14, end: 17 },
      { title: "Өзіндік жұмыс", start: 15, end: 18 },
    ],
    work: [
      { title: "Планерка", start: 9, end: 10 },
      { title: "Фокус", start: 10, end: 13 },
      { title: "Түскі", start: 13, end: 14 },
      { title: "Митинг", start: 14, end: 15.5 },
      { title: "Код", start: 15, end: 18 },
    ],
    exam: [
      { title: "Қайталау", start: 8, end: 11 },
      { title: "Үзіліс", start: 11, end: 11.5 },
      { title: "Емтихан", start: 12, end: 14 },
      { title: "Демалыс", start: 14, end: 15 },
      { title: "Қайталау 2", start: 15, end: 19 },
    ],
  };

  global.ZhosparFeatures = {
    overlaps,
    sortByEnd,
    scheduleMax,
    scheduleWithPriority,
    scheduleWeighted,
    scheduleVariant,
    freeGaps,
    explainConflicts,
    scheduleProjects,
    bookingConflicts,
    scheduleBookings,
    explainBookingConflicts,
    weekDates,
    dateKey,
    TEMPLATES,
  };
})(window);
