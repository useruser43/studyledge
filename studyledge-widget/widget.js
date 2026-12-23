const API = "https://studyledge.com/api/t", SITE = "https://studyledge.com";
const NY = "America/New_York", HOUR = 3600000;
const REFRESH = 30;

// Dates from the widget kit: a day is a whole number, counted in calendar days.
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (ms, zone) => {
  const p = {};
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date(ms))) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, locale, options) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));

// Data
const named = slug => slug.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
// A series shares its first words, so a name too long for its line loses those: "…Infiltrating The Airship".
const fit = (name, max = 20) => { let words = name.split(" "); while (words.length > 1 && words.join(" ").length > max) words = words.slice(1); const kept = words.join(" "); return kept === name ? name : "…" + kept; };
const pairs = list => (Array.isArray(list) ? list : []).filter(e => Array.isArray(e) && typeof e[0] === "string" && e[1] > 0).slice(0, 12);
const full = (n, ctx) => new Intl.NumberFormat(ctx.locale).format(n);
const short = (n, ctx) => n < 10000 ? full(n, ctx) : new Intl.NumberFormat(ctx.locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);
const dataDay = ctx => dayOf(ctx.state.at, NY);
const isFirstDay = ctx => ctx.state.first === dataDay(ctx);
const opensToday = ctx => Math.max(0, ctx.state.sum - ctx.state.days[dataDay(ctx)]);

// A day's opens need its own first sum and the next day's. Without both, the day is null and stays empty.
function lastDays(ctx) {
  const { days, sum } = ctx.state, end = dataDay(ctx);
  return Array.from({ length: 7 }, (_, i) => {
    const day = end - 6 + i, from = days[day], to = day === end ? sum : days[day + 1];
    return { day, today: day === end, opens: from == null || to == null || to < from ? null : to - from };
  });
}
function trend(ctx) {
  const [now] = ctx.state.now, [week] = ctx.state.week;
  if (now && now[1] >= 3) return { label: "Trending now", brief: "Trending", name: named(now[0]), count: full(now[1], ctx) + " people" };
  return week ? { label: "Popular this week", name: named(week[0]), count: short(week[1], ctx) + " opens" } : null;
}

// Look: the site's own blue on its own light and dark grounds.
const P = (light, dark) => ({ light, dark });
const GROUND = P("#FFFFFF", "#0F1216"), INK = P("#1D2530", "#E4E8ED"), GRAY = P("#1D2530B3", "#E4E8EDB3");
const BLUE = P("#1F5CCC", "#8FB8E8"), PALE = P("#A9C2EE", "#3D5678"), LEDGE = { color: INK, opacity: 0.3 };
const FULL = { maxWidth: "infinity", maxHeight: "infinity" }, LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const t = (s, font, o = {}) => Text(s, { font, weight: "semibold", color: INK, lineLimit: 1, ...o });
const soft = (s, font = 13, o = {}) => t(s, font, { weight: "regular", color: GRAY, ...o });
const gap = Spacer({ minLength: 6 }), ROOMLESS = ["small", "medium"], TWO_LINES = name => name.length > 18;

function heroLabel(ctx) {
  if (isFirstDay(ctx)) return "All-time opens";
  const day = dataDay(ctx), { at } = ctx.state;
  if (day !== dayOf(ctx.now, NY)) return "Opens " + sayDay(day, ctx.locale, { month: "short", day: "numeric" });
  if (ctx.now - at <= HOUR) return "Opens today";
  return "Opens by " + new Intl.DateTimeFormat(ctx.locale, { hour: "numeric", minute: "2-digit", hour12: ctx.units.hours === 12, timeZone: ctx.timeZone }).format(new Date(at));
}
const hero = (ctx, allTime) => {
  const first = isFirstDay(ctx), tight = TWO_LINES(trend(ctx)?.name ?? "") ? 1 : 0;
  const size = ROOMLESS.includes(ctx.family) ? (first ? [34, 28] : [48, 34])[tight] : 48;
  return VStack({ align: "leading", spacing: 0, ...LEFT },
    soft(heroLabel(ctx), 15, { minScale: 0.8 }),
    t(short(first ? ctx.state.sum : opensToday(ctx), ctx), size, { weight: "bold", color: BLUE, minScale: 0.6, contentTransition: "numericText", accentable: true }),
    first ? soft(full(opensToday(ctx), ctx) + " since added", ROOMLESS.includes(ctx.family) && tight ? 13 : 15, { minScale: 0.8 }) : allTime ? soft(full(ctx.state.sum, ctx) + " all time", 15, { minScale: 0.8 }) : null);
};
const block = (label, name, count, spacing = 6) => VStack({ align: "leading", spacing, ...LEFT }, soft(label), t(fit(name), 15, { minScale: 0.7 }), count ? soft(count) : null);
const trendShort = ctx => { const x = trend(ctx); return x && VStack({ align: "leading", spacing: TWO_LINES(x.name) ? 2 : ctx.family === "medium" ? 6 : 4, ...LEFT }, TWO_LINES(x.name) ? t(x.name, 13, { lineLimit: 2, lineGap: 0, minScale: 0.7 }) : t(x.name, 15, { minScale: 0.8 }), soft(x.brief ? x.brief + ", " + x.count : x.label, 13, { minScale: 0.8 })); };
const trendBlock = ctx => { const x = trend(ctx); return x && block(x.label, x.name, x.count); };
const pickLabel = pick => pick.kind === "rise" ? "Rising pick" : "Daily pick";
const row = (name, count, height = 22) => HStack({ spacing: 8, height, maxWidth: "infinity" }, t(name, 13, { weight: "medium", minScale: 0.8, ...LEFT }), soft(count, 13, { monospacedDigit: true, fixedSize: true }));
const top = (ctx, n) => VStack({ align: "leading", spacing: 0, ...LEFT }, soft("Top this week", 13, { padding: { bottom: 2 } }),
  ctx.state.week.slice(0, n).map(([slug, opens]) => row(named(slug), short(opens, ctx))));
const peopleTitle = ctx => soft(ctx.state.now.length ? "People, last 4 hours" : "No one in the last 4 hours", 13, { padding: { bottom: 2 } });
const people = (ctx, n) => ctx.state.now.slice(0, n).map(([slug, count]) => row(named(slug), full(count, ctx)));
const pickRow = ctx => ctx.state.pick && HStack({ spacing: 8, maxWidth: "infinity" }, soft(pickLabel(ctx.state.pick)), t(named(ctx.state.pick.s), 13, { minScale: 0.8, maxWidth: "infinity", frameAlign: "trailing" }));

// The last 7 days as books on a ledge: the height is the day's opens.
function shelf(ctx, h) {
  const days = lastDays(ctx), max = Math.max(1, ...days.map(d => d.opens ?? 0));
  return VStack({ spacing: 0, maxWidth: "infinity" },
    HStack({ align: "bottom", spacing: 0, height: h + 18, frameAlign: "bottom" }, days.map(d => VStack({ spacing: 2, maxWidth: "infinity" },
      d.opens == null ? null : [soft(short(d.opens, ctx), 13, { minScale: 0.7 }), RoundedRectangle({ radius: 3, width: 26, height: Math.max(2, h * d.opens / max), fill: d.today ? BLUE : PALE })]))),
    Rectangle({ height: 3, maxWidth: "infinity", fill: LEDGE }),
    HStack({ spacing: 0, padding: { top: 3 } }, days.map(d => soft(sayDay(d.day, ctx.locale, { weekday: "short" }), 13, { maxWidth: "infinity", ...(d.today ? { weight: "semibold", color: INK } : {}) }))));
}

// A title in medium: a book lying on its side, as long as its opens.
const lying = (ctx, n) => VStack({ align: "leading", spacing: 4, ...LEFT }, soft("Top this week"), ctx.state.week.slice(0, n).map(([slug, opens]) => VStack({ align: "leading", spacing: 2, ...LEFT },
  row(fit(named(slug), 16), short(opens, ctx), 16), RoundedRectangle({ radius: 2, width: Math.max(4, 160 * opens / ctx.state.week[0][1]), height: 5, fill: PALE }))));

// The whole widget opens the site. The refresh button needs room of its own, so the links stand around it.
const site = (...kids) => Link(SITE, VStack({ align: "leading", spacing: 0, ...FULL, frameAlign: "topLeading" }, kids));
const refresh = Button({ action: "refresh" }, Icon("arrow-clockwise", { label: "Refresh", font: 17, color: GRAY, width: 32, height: 32, frameAlign: "topTrailing" }));
function body(ctx) {
  const f = ctx.family, { pick } = ctx.state;
  const column = (...kids) => VStack({ align: "leading", spacing: 0, ...FULL, frameAlign: "topLeading" }, kids);
  if (ctx.state.sum == null) return VStack({ spacing: 0, ...FULL }, f === "small" ? null : HStack({ maxWidth: "infinity" }, Spacer(), refresh),
    Link(SITE, VStack({ spacing: 8, ...FULL }, Icon("chart-bar", { font: 28, color: BLUE, label: "Site opens" }), soft("Waiting for the first opens", 15, { lineLimit: 2, textAlign: "center" }))));
  if (f === "small") return site(hero(ctx), gap, trendShort(ctx));
  if (f === "medium") return HStack({ spacing: 20, ...FULL }, VStack({ width: 122, maxHeight: "infinity" }, site(hero(ctx), gap, trendShort(ctx))), column(
    HStack({ align: "top", spacing: 0, height: 38, maxWidth: "infinity" }, site(pick && block(pickLabel(pick), fit(named(pick.s), 16), null, 4)), refresh), gap, Link(SITE, lying(ctx, 2))));
  const wide = f === "extraWide";
  const head = HStack({ align: "top", spacing: 16, height: 98 }, site(hero(ctx, true)), VStack({ align: "trailing", spacing: 4, ...FULL }, wide ? null : refresh, site(trendBlock(ctx))));
  if (wide) return HStack({ spacing: 32, ...FULL }, column(head, gap, site(shelf(ctx, 120), gap, pickRow(ctx))), column(
    HStack({ align: "top", height: 32, maxWidth: "infinity" }, site(peopleTitle(ctx)), refresh), site(people(ctx, 5), gap, top(ctx, 6))));
  if (f === "extraLarge") return column(head, gap, site(shelf(ctx, 72), gap, pickRow(ctx), gap, peopleTitle(ctx), people(ctx, 4), gap, top(ctx, 6)));
  return column(head, gap, site(shelf(ctx, 36), gap, pickRow(ctx), gap, top(ctx, 4)));
}

const lock = (ctx, draw) => ctx.state.sum == null ? Text("StudyLedge", { font: 15, lineLimit: 1, minScale: 0.6 }) : draw();

widget = {
  layout: 2,
  // days: the first all-time sum of each New York day. first: the day the widget was added.
  initialState: { days: {}, first: null, at: null, sum: null, week: [], now: [], pick: null },
  refreshMinutes: REFRESH,
  async load(ctx) {
    const r = await fetch(API);
    if (!r.ok) throw new Error("HTTP " + r.status + " for opens: " + (await r.text()).slice(0, 200));
    const d = await r.json();
    const sum = Object.values(d?.total ?? {}).reduce((a, n) => a + (Number.isFinite(n) ? n : 0), 0);
    // The site answers 200 with empty data when its database fails. Throwing keeps the last good state.
    if (!(sum > 0)) throw new Error("Empty reply for opens");
    const s = ctx.state, day = dayOf(ctx.now, NY);
    s.first ??= day;
    s.days[day] ??= sum;
    for (const key of Object.keys(s.days)) if (+key < day - 6) delete s.days[key];
    Object.assign(s, { at: ctx.now, sum, week: pairs(d.week), now: pairs(d.now), pick: typeof d.pick?.s === "string" ? { s: d.pick.s, kind: d.pick.kind } : null });
  },
  // Two pictures ahead: when the numbers get old, and at midnight in New York.
  timeline(ctx) {
    if (ctx.state.at == null) return [];
    let midnight = Math.floor(ctx.now / HOUR) * HOUR + HOUR;
    while (dayOf(midnight, NY) === dayOf(ctx.now, NY)) midnight += HOUR;
    return [ctx.state.at + HOUR, midnight].filter(at => at > ctx.now).sort((a, b) => a - b).map(at => ({ at: at + 1000, state: {} }));
  },
  actions: { async refresh(ctx) { await widget.load(ctx); } },
  leftOut: { small: ["refresh"] },
  render(ctx) {
    return VStack({ spacing: 0, containerBackground: { linear: [GROUND, GROUND] }, tint: BLUE, color: INK, padding: 4, ...FULL }, body(ctx));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => lock(ctx, () => VStack({ spacing: 0 }, Text(short(isFirstDay(ctx) ? ctx.state.sum : opensToday(ctx), ctx), { font: 17, weight: "bold", lineLimit: 1, minScale: 0.6 }), Text("opens", { font: 13 }))),
    rectangular: ctx => lock(ctx, () => VStack({ align: "leading", spacing: 0, ...LEFT },
      Text(heroLabel(ctx), { font: 15, weight: "semibold", lineLimit: 1 }),
      Text(short(isFirstDay(ctx) ? ctx.state.sum : opensToday(ctx), ctx), { font: 15, lineLimit: 1 }),
      Text(fit(trend(ctx)?.name ?? ""), { font: 15, lineLimit: 1, minScale: 0.7, color: "secondary" }))),
    inline: ctx => lock(ctx, () => Text(isFirstDay(ctx) ? short(ctx.state.sum, ctx) + " all-time opens" : heroLabel(ctx) + ": " + short(opensToday(ctx), ctx))),
  },
};
