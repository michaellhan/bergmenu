(() => {
  // PostHog events (index.html loads it); a no-op if it's blocked or missing
  const track = (event, props) => { try { window.posthog?.capture?.(event, props); } catch (_) {} };
  const TZ = "America/New_York";
  const $ = (s) => document.querySelector(s);
  const grid = $("#grid"), tabs = $("#daytabs"), range = $("#range");
  const prev = $("#prev"), next = $("#next"), allBox = $("#all"), q = $("#q");
  // raw: the hall's menu as scraped; data: with the fixes applied
  const state = { raw: null, data: null, hall: null, week: 0, day: 0, meal: "Lunch", open: new Set(), q: "" };

  // Collapse HUDS's many stations into a few groups, by station. Mains
  // (unlabelled, at the top), soup and dessert always show; sides sit behind
  // "more". Condiments, toppings and breads aren't dishes: they never count
  // toward "more" and show as a single "With" line once it's opened.
  //
  // The grad cafés have their own stations (CAFE_MAINS, plus pizza, paninis
  // and an all-day breakfast). Those mix the day's dishes with plain sides and
  // condiments, so items there are sorted by name: a protein or dish word
  // makes a main, else a side word makes a side, and condiments are add-ons.
  const CAFE_MAINS = ["station", "fresh fired", "plant forward", "global comforts",
    "international cuisine", "comfort foods", "daily bowl"];
  const GROUPS = [
    ["Mains", ["entrees", "veg,vegan", "halal", "brunch", "chili bar/stew",
               "breakfast entrees", "breakfast meats", "breakfast bakery", ...CAFE_MAINS]],
    // sides go right under the mains they're served with, once opened
    ["Sides", ["plant protein", "starch and potatoes", "vegetables", "delish"]],
    ["Soup", ["today's soup", "daily soups"]],
    ["Pizza & sandwiches", ["pizza", "paninis"]],
    ["Dessert", ["desserts", "miscellaneous"]],
    ["Breakfast", ["breakfast"]],
  ];
  const DEFAULT_OPEN = new Set(["Mains", "Soup", "Pizza & sandwiches", "Dessert"]);
  // a meal with at most this many lines shows in full, with no "+" folds
  const SHORT_CARD = 10;
  const PASTA = "whole grain pasta bar";
  const BREAD = /cornbread|bread|roll|hawaiian|biscuit|cracker|tortilla/i;
  const TOPPING = /topping|sauce|sprinkles|cherry|cherries|fudge|whipped|sugar|^banana$/i;
  // a dessert in its own right, whatever it's topped with ("Sugar Cookie")
  const SWEET = /cookie|cake|brownie|blondie|\bbars?\b|\bpie\b|pudding|cobbler|crisp|crumble|tart|parfait|donut|muffin|mousse/i;
  const CONDIMENT = /sauce|salsa|chutney|raita|sour cream|guacamole|pico de gallo|crema|dressing|vinaigrette|mayo|butter$|lettuce|^shredded|^diced|^sliced|^chopped|bacon bits|pickle|wedges|naan|garlic bread|cornbread|biscuits|chips|broth|^cheddar vegan$|^lettuce$/i;
  const DISH = /chicken|beef|pork|tofu|salmon|fish|shrimp|cod\b|turkey|tempeh|seitan|paneer|egg|sausage|bacon|ham\b|burger|bowl|lo mein|pasta|penne|curry|stew|dal\b|chole|koshari|bajias|tikki|paella|casserole|mac & cheese|parmesan|ramen|pho|taco|burrito|quesadilla|banh mi|sandwich|wrap|sub\b|plate|fajita|gyro|souvlaki|ribs|barbacoa|carnitas|guisada|tagine|masala|potstickers|skillet|shakshuka|omelette|pancakes|waffles|french toast|quiche|scramble|hash\b/i;
  const SIDE = /rice|potato|fries|tots|hashbrowns|beans|broccoli|carrots|zucchini|squash|kale|cabbage|spinach|vegetabl|corn|mushrooms|peppers|onions|cole slaw|salad|greens|orzo|noodles|quinoa|farro|lentils|chick ?peas|asparagus|eggplant|cauliflower|gomen|fossolia|starch|oatmeal|fruit|berries|bananas|oranges|pineapple|melon|cantaloupe|apples|yogurt|cottage cheese/i;
  // null = an add-on (the "Sides" station is all sauces, garnishes and bread)
  const groupOf = (cat, name) => {
    const c = cat.toLowerCase();
    if (c === "sides" || c === "bread choices") return null;
    if (CAFE_MAINS.includes(c) || c === "breakfast") {
      if (DISH.test(name)) return c === "breakfast" ? "Breakfast" : "Mains";
      if (CONDIMENT.test(name)) return null;
      if (SIDE.test(name)) return c === "breakfast" ? "Breakfast" : "Sides";
      return c === "breakfast" ? "Breakfast" : "Mains";
    }
    if (c === "chili bar/stew" && BREAD.test(name)) return null;
    if (c === "desserts" && TOPPING.test(name) && !SWEET.test(name)) return null;
    for (const [g, names] of GROUPS) if (names.includes(c)) return g;
    return "Sides";
  };

  // "Every day" is split by kind, in this order, so it reads as a few short
  // lists rather than one A-Z run of everything out that meal. Stations that
  // are one kind of thing name it. The rest go by name, because a station can
  // mean anything: at breakfast the Salad Bar is citrus and hummus, and the
  // Featured Special Bar is yogurt and cream cheese.
  const EVERYDAY = ["Eggs & protein", "Egg toppings", "Waffles & oatmeal", "Bagels & muffins", "Yogurt & granola", "Fruit",
    "Grill", "Deli", "Toppings", "Pizza & sandwiches", "Bowls", "Salad bar", "Grains & beans", "Salad toppings",
    "Grab & go", "Gut health", "Bread", "Soft serve", "Sides"];
  const EVERYDAY_STATIONS = {
    "build your own": "Waffles & oatmeal", "bagel": "Bagels & muffins",
    "fresh fruit": "Fruit", "salad selections": "Fruit",
    "from the grill": "Grill", "sand/ deli": "Deli", "pizza": "Pizza & sandwiches", "paninis": "Pizza & sandwiches",
    "craft bowls": "Bowls", "daily bowl": "Bowls", "station": "Bowls", "special bar": "Grab & go", "miscellaneous": "Grab & go",
    "brown rice station": "Grains & beans", "gut health station": "Gut health", "extras": "Gut health",
    "bread choices": "Bread", "desserts": "Soft serve",
  };
  const PROTEIN = /\beggs?\b|tofu|sausage|bacon|\bham\b|chicken|turkey|tuna|salmon/i;
  const FRUIT = /fruit|apple|banana|blueberr|strawberr|raspberr|orange|kiwi|melon|cantaloupe|pineapple|mango/i;
  // what's on a burger or sandwich rather than the burger itself
  const FIXINGS = /rolls$|^(cheddar|swiss) cheese|lettuce|^sliced (red onions|tomatoes)|sour cream|salsa|pesto|pickle|guacamole$/i;
  // first match wins: preserves and cranberries before fruit, cream and
  // cottage cheese before egg toppings
  const BREAKFAST_KINDS = [
    ["Eggs & protein", PROTEIN],
    ["Waffles & oatmeal", /waffle|oatmeal|overnight oats|syrup/i],
    ["Bagels & muffins", /bagel|muffin|cream cheese|preserves|sun butter|honey butter|hummus|avocado/i],
    ["Yogurt & granola", /yogurt|cottage cheese|granola/i],
    ["Fruit", FRUIT],
    ["Egg toppings", /cheese|spinach|onions|tomatoes/i],
    ["Soft serve", /soft serve|ice cream/i],
  ];
  const SALAD_KINDS = [
    ["Eggs & protein", PROTEIN],
    ["Salad toppings", /cheese|yogurt|cranberr|apple rings|seeds|wonton|sauce|vinaigrette|vinegar/i],
    ["Grains & beans", /barley|farro|millet|quinoa|sorghum|tabouleh|beans|chick ?peas|hummus/i],
    ["Fruit", FRUIT],
  ];
  const everydayGroup = (meal, cat, name) => {
    const c = cat.toLowerCase();
    const station = EVERYDAY_STATIONS[c];
    if (station) return (station === "Grill" || station === "Deli") && FIXINGS.test(name) ? "Toppings" : station;
    const salad = c === "salad bar";
    const kinds = salad && meal !== "Breakfast" ? SALAD_KINDS : BREAKFAST_KINDS;
    const kind = kinds.find(([, re]) => re.test(name));
    return kind ? kind[0] : salad ? "Salad bar" : "Sides";
  };

  const nowParts = () => {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
    const g = (t) => p.find((x) => x.type === t).value;
    return { iso: `${g("year")}-${g("month")}-${g("day")}`, mins: (Number(g("hour")) % 24) * 60 + Number(g("minute")) };
  };
  const todayISO = () => nowParts().iso;
  const parse = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
  const fmt = (iso, o) => parse(iso).toLocaleDateString("en-US", o);

  try { allBox.checked = localStorage.getItem("berg.all") === "1"; } catch (_) {}
  document.body.classList.toggle("showall", allBox.checked);

  const addDays = (iso, n) => { const d = parse(iso); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };

  // Hours in minutes after midnight, Eastern: the one place they're written
  // down (the hours popover is built from this), from HUDS's Dining Houses
  // page. Rows: [meal, start, end, weekdays (0 = Sun), note, no posted end].
  // At Annenberg Sunday lunch is brunch; Brain Break runs Sunday through
  // Thursday nights. The Houses list Brain Break with a start time only.
  const hm = (h, m = 0) => h * 60 + m;
  const BERG_HOURS = [
    ["Breakfast", hm(7, 30), hm(10, 30)],
    ["Lunch", hm(11, 30), hm(14)],
    ["Dinner", hm(16, 30), hm(19, 30)],
    ["Brain Break", hm(21), hm(23), [0, 1, 2, 3, 4], "Sun–Thu"],
  ];
  const houseHours = (dinner) => [
    ["Breakfast", hm(7, 30), hm(10, 30)],
    ["Lunch", hm(11, 30), hm(14), [1, 2, 3, 4, 5], "Mon–Fri"],
    ["Brunch", hm(11, 30), hm(14), [0, 6], "Sat & Sun"],
    ...dinner,
    ["Brain Break", hm(21), hm(23), [0, 1, 2, 3, 4], "Sun–Thu", true],
  ];
  const HOUSE_HOURS = houseHours([["Dinner", hm(17), hm(19, 30)]]);
  const CURRIER_HOURS = houseHours([
    ["Dinner", hm(17), hm(20), [0, 1, 2, 3, 4], "Sun–Thu"],
    ["Dinner", hm(17), hm(19, 30), [5, 6], "Fri & Sat"],
  ]);
  const BERG_NOTE = "Sundays are brunch: a continental breakfast, then the full brunch at 11:30. Brain Break is a late-night self-serve snack spread. Holidays and breaks differ; a meal with no menu posted shows as closed.";
  const HOUSE_NOTE = "Breakfast is continental, and weekend lunch is brunch. Brain Break is a late-night self-serve snack spread. Holidays and breaks differ; a meal with no menu posted shows as closed.";
  const HOUSE_MEALS = ["Breakfast", "Lunch", "Dinner", "Brain Break"];

  // Every hall the picker offers. `file` is data/<file>.json from scrape.py;
  // Houses that share a kitchen share a file. The grad cafés have no hours
  // here (so no open/closed line), and most post one all-day menu.
  const house = (id, name, file, hours = HOUSE_HOURS) => ({ id, name, file, group: "Houses", hours, note: HOUSE_NOTE, meals: HOUSE_MEALS });
  const grad = (id, name, file, meals = ["All Day"]) => ({ id, name, file, group: "Grad schools", hours: [], meals });
  // "All halls" puts one meal at Annenberg and every House side by side. Its
  // hours are the Houses' (to open on the next meal); it shows no status line.
  const COMPARE = { id: "all", name: "All halls", file: null, group: "Compare", hours: HOUSE_HOURS, meals: HOUSE_MEALS, compare: true };
  const HALLS = [
    COMPARE,
    { id: "annenberg", name: "Annenberg", file: "menu", group: "First-years", hours: BERG_HOURS, note: BERG_NOTE, meals: HOUSE_MEALS },
    house("adams", "Adams", "adams"),
    house("cabot", "Cabot", "cabot-pfoho"),
    house("currier", "Currier", "currier", CURRIER_HOURS),
    house("dunster", "Dunster", "dunster-mather"),
    house("eliot", "Eliot", "eliot"),
    house("kirkland", "Kirkland", "kirkland"),
    house("leverett", "Leverett", "leverett"),
    house("lowell", "Lowell", "lowell-quincy-winthrop"),
    house("mather", "Mather", "dunster-mather"),
    house("pfoho", "Pforzheimer", "cabot-pfoho"),
    house("quincy", "Quincy", "lowell-quincy-winthrop"),
    house("winthrop", "Winthrop", "lowell-quincy-winthrop"),
    grad("hls", "Law School", "hls"),
    grad("hks", "Kennedy School", "hks"),
    grad("gsd", "Design School", "gsd"),
    grad("gsas", "GSAS Commons", "gsas", ["Lunch", "Dinner"]),
    grad("sec", "SEC", "sec"),
  ];
  const DEFAULT_HALL = HALLS.find((h) => h.id === "annenberg");
  const hallById = (id) => HALLS.find((h) => h.id === (id || "").toLowerCase());
  // the kitchens "All halls" compares: Annenberg and the Houses, one per file
  const KITCHENS = [];
  for (const h of HALLS) {
    if (h.group !== "First-years" && h.group !== "Houses") continue;
    const k = KITCHENS.find((x) => x.file === h.file);
    if (k) k.halls.push(h); else KITCHENS.push({ file: h.file, halls: [h] });
  }
  for (const k of KITCHENS) k.name = k.halls.map((h) => h.name).join(" · ");
  let HOURS = BERG_HOURS, MEALS = HOUSE_MEALS;
  const dayData = (iso) => {
    for (const w of state.data ? state.data.weeks : []) for (const d of w.days) if (d.date === iso) return d;
  };
  // Holidays and breaks: a day inside the scraped range with no posted meal
  // counts as closed for that meal. Outside the range, trust the schedule.
  // (the Houses' Saturday brunch is posted as lunch)
  const slotMeal = (d, slot) => d.meals.find((m) => m.name === slot
    || (m.name === "Brunch" && (slot === "Breakfast" || slot === "Lunch"))
    || (m.name === "Lunch" && slot === "Brunch"));
  // HUDS posts "Kirkland House Closed for Special Event" as a dish; the
  // scraper turns it into the meal's `closed` list of hall ids ("all": the kitchen)
  const closedFor = (m, hall = state.hall) => !!(m && m.closed) && (m.closed.includes("all") || m.closed.includes(hall.id));
  const served = (d, slot) => { const m = slotMeal(d, slot); return !!m && !closedFor(m); };
  // A break: from the scraper's breakFrom until the day it reopens (unknown
  // until HUDS posts that menu), every meal is off.
  const onBreak = (iso) => {
    const b = state.data && state.data.breakFrom;
    return !!b && iso >= b && (!state.data.reopens || iso < state.data.reopens);
  };
  const BREAKS = { 11: "Thanksgiving break", 12: "winter break", 1: "winter break", 3: "spring break", 5: "the summer", 6: "the summer", 7: "the summer", 8: "the summer" };
  const breakName = (iso) => BREAKS[Number(iso.slice(5, 7))] || "break";
  const slotsFor = (iso) => {
    const wd = parse(iso).getDay(), d = dayData(iso);
    if (!d && onBreak(iso)) return [];
    return HOURS.filter(([, , , days]) => !days || days.includes(wd))
      .map(([n, a, b, , , open]) => [wd === 0 && n === "Lunch" ? "Brunch" : n, a, b, open])
      .filter(([n]) => !d || served(d, n));
  };
  const clock = (m, ampm = true) => {
    const h = Math.floor(m / 60) % 24, mm = m % 60;
    return `${h % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""}${ampm ? (h < 12 ? " AM" : " PM") : ""}`;
  };
  // "7:30 – 10:30 AM", "11:30 AM – 2 PM", "from 9 PM"
  const span = (a, b, open) => open ? `from ${clock(a)}` : `${clock(a, (a < 720) !== (b < 720))} – ${clock(b)}`;

  function buildHours() {
    const table = $("#hoursTable");
    table.replaceChildren();
    for (const [n, a, b, , note, open] of HOURS) {
      const tr = el("tr");
      const td = el("td", null, span(a, b, open));
      if (note) td.append(" ", el("small", null, note));
      tr.append(el("th", null, n), td);
      table.append(tr);
    }
    $("#hoursNote").textContent = state.hall.note || "";
  }

  function updateStatus() {
    const { iso, mins } = nowParts();
    const box = $("#status"), text = $("#statusText");
    box.hidden = !HOURS.length || !!state.hall.compare;
    if (box.hidden) return;
    const cur = slotsFor(iso).find(([, a, b]) => mins >= a && mins < b);
    let msg;
    if (cur) {
      const left = cur[2] - mins;
      msg = cur[3] ? `Open · ${cur[0]}` : `Open · ${cur[0]} ${left <= 30 ? `ends in ${left} min` : `until ${clock(cur[2])}`}`;
    } else {
      const next = slotsFor(iso).find(([, a]) => a > mins);
      if (next) {
        const wait = next[1] - mins;
        msg = `Closed · ${next[0]} ${wait <= 60 ? `in ${wait} min` : `at ${clock(next[1])}`}`;
      } else {
        // the next day that's open at all (skips holidays and breaks)
        msg = "Closed";
        // on a break, or done for the night before one
        if (onBreak(iso) || onBreak(addDays(iso, 1))) {
          const back = state.data.reopens;
          msg = `Closed for ${breakName(state.data.breakFrom)}` + (back ? ` · back ${fmt(back, { month: "short", day: "numeric" })}` : "");
        }
        for (let i = 1; i <= 21 && msg === "Closed"; i++) {
          const s = slotsFor(addDays(iso, i))[0];
          if (!s) continue;
          const when = i === 1 ? "tomorrow" : i < 7 ? fmt(addDays(iso, i), { weekday: "short" }) : fmt(addDays(iso, i), { month: "short", day: "numeric" });
          msg = `Closed · ${s[0]} ${when} at ${clock(s[1])}`;
        }
      }
    }
    text.textContent = msg;
    box.classList.toggle("open", !!cur);
  }

  // The view to open on: the next meal still to come (Brain Break included);
  // after the last one, the first meal of the next day that's open.
  function defaultView() {
    const { iso: t, mins } = nowParts();
    // no hours (the grad cafés): the first day from today with a menu
    if (!HOURS.length) {
      for (let i = 0; i <= 21; i++) {
        const d = dayData(addDays(t, i));
        if (d && d.meals.length) return { iso: d.date, meal: (MEALS.find((m) => d.meals.some((x) => x.name === m)) || MEALS[0]) };
      }
      return { iso: t, meal: MEALS[0] };
    }
    const chip = (slot) => slot === "Brunch" ? "Lunch" : slot;
    const next = slotsFor(t).find(([, , end]) => mins < end);
    if (next) return { iso: t, meal: chip(next[0]) };
    for (let i = 1; i <= 21; i++) {
      const s = slotsFor(addDays(t, i))[0];
      if (s) return { iso: addDays(t, i), meal: chip(s[0]) };
    }
    return { iso: addDays(t, 1), meal: "Breakfast" };
  }
  const locate = (iso) => {
    const wi = state.data.weeks.findIndex((w) => iso >= w.start && iso <= w.end);
    if (wi < 0) return false;
    const di = state.data.weeks[wi].days.findIndex((d) => d.date === iso);
    if (di < 0) return false;
    state.week = wi; state.day = di;
    return true;
  };
  // `auto` remembers the default view we last applied, so we can tell whether
  // the user is still on it or has navigated away.
  let auto = "";
  const viewKey = () => state.data.weeks[state.week].days[state.day].date + "|" + state.meal;
  function pickDefaults() {
    const v = defaultView(), t = todayISO();
    state.meal = v.meal;
    wantMeal = null;
    if (!locate(v.iso) && !locate(t)) {
      state.week = t < state.data.weeks[0].start ? 0 : state.data.weeks.length - 1;
      state.day = 0;
    }
    auto = viewKey();
  }

  // Sunday breakfast and lunch are one brunch menu; either chip shows it.
  const mealFor = (d) => d.meals.find((m) => m.name === state.meal)
    || (state.meal === "Breakfast" || state.meal === "Lunch" ? d.meals.find((m) => m.name === "Brunch") : undefined);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // `fk` (a fix key) gives the dish a remove / put-back button while editing;
  // otherwise the dish is a button that opens its nutrition label. `where` says
  // where it's served ({file, date, meal, hall}), for the label's "coming up".
  function itemLi(it, fk, where) {
    const li = el("li", (it.staple ? "staple" : "") + (it.removed ? " removed" : ""));
    if (edit) li.append(el("span", null, it.name));
    else {
      const b = el("button", "dish");
      b.append(el("span", "dn", it.name));
      const n = nutLine(it.name);
      if (n) b.append(el("small", "nut", n));
      b.onclick = () => openDish(it, where);
      li.append(b);
    }
    if (edit && fk) {
      const b = el("button", "x", it.removed ? "↺" : "×");
      b.title = it.removed ? "Put back" : "Remove";
      b.setAttribute("aria-label", `${b.title} ${it.name}`);
      b.onclick = () => change(fk, (f) => {
        if (it.removed) f.remove = f.remove.filter((n) => n !== it.name);
        else if (it.added) f.add = f.add.filter((a) => a.name !== it.name);
        else f.remove.push(it.name);
      });
      li.append(b);
    }
    return li;
  }

  function dayHead(d, today) {
    const head = el("div", "dayhead");
    head.append(el("span", "wd", d.weekday.slice(0, 3)));
    head.append(d.date === today ? el("span", "pill", "Today") : el("span", "dt", fmt(d.date, { month: "short", day: "numeric" })));
    return head;
  }

  // a link straight to one day's meal: ?h=mather&d=2026-10-02&m=Dinner
  // (no h for Annenberg)
  const hallParam = () => state.hall === DEFAULT_HALL ? {} : { h: state.hall.id };
  const viewURL = (iso, meal) => {
    const p = new URLSearchParams({ ...hallParam(), d: iso, m: meal });
    return location.origin + location.pathname + "?" + p;
  };
  const SHARE_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg>';
  // Share sheet where there is one (phones, Safari), else copy the link.
  // Two buttons: an icon in the card header (desktop) and a labelled one under
  // the list (phones, where the header is hidden).
  function shareButtons(d, meal, dishes) {
    const when = fmt(d.date, { weekday: "long", month: "short", day: "numeric" });
    const title = state.hall.compare ? `${meal.name} at every dining hall, ${when}` : `${meal.name === "All Day" ? "Menu" : meal.name} at ${state.hall.name}, ${when}`;
    const url = viewURL(d.date, meal.name === "Brunch" ? state.meal : meal.name);
    const onclick = async (e) => {
      const b = e.currentTarget;
      if (navigator.share) {
        try { await navigator.share({ title, text: dishes.length ? `${title}: ${dishes.join(", ")}` : title, url }); track("meal_shared", { method: "share", meal: meal.name, hall: state.hall.id }); } catch (_) {}
        return;
      }
      try { await navigator.clipboard.writeText(url); } catch (_) { return; }
      track("meal_shared", { method: "copy", meal: meal.name, hall: state.hall.id });
      b.classList.add("copied");
      const label = b.querySelector("span");
      if (label) label.textContent = "Link copied";
      b.title = "Link copied";
      setTimeout(() => { b.classList.remove("copied"); if (label) label.textContent = "Share"; b.title = "Share this meal"; }, 1600);
    };
    const icon = el("button", "share icon");
    icon.innerHTML = SHARE_SVG;
    const bar = el("button", "share bar");
    bar.innerHTML = SHARE_SVG;
    bar.append(el("span", null, "Share"));
    for (const b of [icon, bar]) { b.title = "Share this meal"; b.setAttribute("aria-label", "Share " + title); b.onclick = onclick; }
    return [icon, bar];
  }
  // put the icon in the header, and the labelled button on the same line as
  // "+ N more" (or at the end of the card when there's nothing more)
  const addShare = (card, d, meal, dishes) => {
    const [icon, bar] = shareButtons(d, meal, dishes);
    card.querySelector(".dayhead").append(icon);
    const row = el("div", "cardfoot");
    const more = card.querySelector(":scope > .more:not(.sidesbtn)");
    if (more) more.replaceWith(row), row.append(more);
    else card.append(row);
    row.append(bar);
  };
  function dayCard(d, today) {
    const card = el("article", "day");
    if (d.date === today) card.classList.add("today");
    else if (d.date < today) card.classList.add("past");
    card.append(dayHead(d, today));
    return card;
  }

  const matches = (name) => name.toLowerCase().includes(state.q);

  // Search mode: every meal, staples included, one card per day with hits.
  function renderSearchDay(d, today) {
    const card = dayCard(d, today);
    let any = false;
    for (const m of d.meals) {
      const seen = new Set(), hits = [];
      for (const c of m.categories) {
        for (const it of c.items) if (matches(it.name) && !seen.has(it.name)) { seen.add(it.name); hits.push(it); }
      }
      if (!hits.length) continue;
      const sec = el("div", "grp");
      sec.append(el("h4", null, m.name));
      const ul = el("ul");
      const at = { file: state.hall.file, hall: state.hall.name, date: d.date, meal: m.name };
      hits.forEach((it) => ul.append(itemLi({ ...it, staple: false }, null, at)));
      sec.append(ul);
      card.append(sec);
      any = true;
    }
    return any ? card : null;
  }

  function renderDay(d, today) {
    if (state.hall.compare) return state.q ? renderCompareSearchDay(d, today) : renderCompareDay(d, today);
    if (state.q) return renderSearchDay(d, today);
    const card = dayCard(d, today);
    const meal = mealFor(d);
    const fk = fixKey(d.date, meal ? meal.name : state.meal);
    if (!meal) {
      // the grad cafés open weekdays only
      const wknd = state.hall.group === "Grad schools" && /^S/.test(d.weekday);
      const none = !d.meals.length ? (onBreak(d.date) ? `Closed for ${breakName(state.data.breakFrom)}` : wknd ? "Closed weekends" : "No menu posted")
        : state.meal === "Brain Break" ? "No Brain Break tonight" : "Not served";
      card.append(el("p", "none", none));
      if (edit) card.append(editBox(fk));
      return card;
    }
    const at = { file: state.hall.file, hall: state.hall.name, date: d.date, meal: meal.name };
    if (closedFor(meal)) {
      card.classList.add("shut");
      card.append(el("p", "closednote", closedText(meal)));
    }
    if (meal.name === "Brunch") card.append(el("p", "mealnote", "Brunch"));
    // while editing, adding a dish sits at the top of the day, in reach
    if (edit) card.append(editBox(fk));

    // Brain Break is one small nightly spread: list all of it, plus the
    // self-serve basics that are out every night.
    if (meal.name === "Brain Break") {
      const bb = HOURS.find(([n]) => n === "Brain Break");
      if (bb) card.append(el("p", "mealnote", span(bb[1], bb[2], bb[5])));
      const sec = el("div", "grp");
      const ul = el("ul");
      meal.categories.flatMap((c) => c.items).forEach((it) => ul.append(itemLi({ ...it, staple: false }, fk, at)));
      sec.append(ul);
      card.append(sec, el("p", "basics", "Plus cereal, bagels and bread, fruit, and drinks"));
      addShare(card, d, meal, meal.categories.flatMap((c) => c.items).map((it) => it.name).slice(0, 6));
      return card;
    }

    // bucket items into groups, dropping staples unless "show everything"
    const buckets = new Map(GROUPS.map(([g]) => [g, []]));
    const staples = [], addons = [], pasta = [], seen = new Set();
    for (const c of meal.categories) {
      for (const it of c.items) {
        if (seen.has(it.name)) continue;
        seen.add(it.name);
        if (c.staple || it.staple) { staples.push({ ...it, kind: everydayGroup(meal.name, c.name, it.name) }); continue; }
        // the pasta bar's shape and sauce make one dish (listed apart while
        // editing, so each can be removed)
        if (c.name.toLowerCase() === PASTA && !edit) { pasta.push(it.name); continue; }
        const g = it.group || groupOf(c.name, it.name);
        (g ? buckets.get(g) : addons).push(it);
      }
    }
    if (pasta.length) buckets.get("Sides").push({ name: "Pasta bar: " + pasta.join(", "), tags: [] });
    const key = d.date + "|" + meal.name;
    const sidesKey = key + "|sides";
    const toggle = (k) => () => { state.open.has(k) ? state.open.delete(k) : state.open.add(k); render(); };
    const hidden = [...buckets].filter(([g, v]) => !DEFAULT_OPEN.has(g) && g !== "Sides" && v.length);
    const dishCount = hidden.reduce((n, [, v]) => n + v.length, 0);
    const extraCount = dishCount + addons.length;
    // Only fold things away when the whole meal would make a long card: a
    // short one just shows everything, and a fold never hides a single line
    // (the "With" add-ons line counts as one).
    const sideCount = buckets.get("Sides").length;
    const shownCount = [...buckets].reduce((n, [g, v]) => n + (DEFAULT_OPEN.has(g) ? v.length : 0), 0);
    const extraLines = dishCount + (addons.length ? 1 : 0);
    const short = shownCount + sideCount + extraLines <= SHORT_CARD;
    const autoSides = short || sideCount <= 1, autoExtras = short || extraLines <= 1;
    // sides get their own toggle, right under the mains they go with
    const open = autoExtras || state.open.has(key) || !!edit;
    const sidesOpen = autoSides || state.open.has(sidesKey) || !!edit;

    let any = false;
    for (const [g, items] of buckets) {
      if (!items.length) continue;
      if (g === "Sides" && !sidesOpen) {
        const b = el("button", "more sidesbtn", `+ ${items.length} side${items.length === 1 ? "" : "s"}`);
        b.onclick = toggle(sidesKey);
        card.append(b);
        continue;
      }
      if (g !== "Sides" && !DEFAULT_OPEN.has(g) && !open) continue;
      const sec = el("div", "grp");
      if (g !== "Mains") sec.append(el("h4", null, g));
      const ul = el("ul");
      items.forEach((it) => ul.append(itemLi(it, fk, at)));
      sec.append(ul);
      if (g === "Sides" && !edit && !autoSides) {
        const b = el("button", "more sidesbtn", "Hide sides");
        b.onclick = toggle(sidesKey);
        sec.append(b);
      }
      card.append(sec);
      any = true;
    }
    if (edit && addons.length) {
      const sec = el("div", "grp");
      sec.append(el("h4", null, "With"));
      const ul = el("ul");
      addons.forEach((it) => ul.append(itemLi(it, fk)));
      sec.append(ul);
      card.append(sec);
    } else if (open && addons.length) {
      card.append(el("p", "with", "With " + addons.map((it) => it.name).join(", ")));
    }
    if (!any && !extraCount && !buckets.get("Sides").length) card.append(el("p", "none", "Nothing new"));
    if (extraCount && !edit && !autoExtras) {
      const b = el("button", "more", open ? "Less" : dishCount ? `+ ${dishCount} more` : "+ extras");
      b.onclick = toggle(key);
      card.append(b);
    }
    if (allBox.checked && staples.length) {
      const sec = el("div", "grp staples");
      sec.append(el("h4", null, "Every day"));
      for (const kind of EVERYDAY) {
        const items = staples.filter((it) => it.kind === kind);
        if (!items.length) continue;
        sec.append(el("h5", null, kind));
        const ul = el("ul");
        items.sort((a, b) => a.name.localeCompare(b.name)).forEach((it) => ul.append(itemLi(it, fk, at)));
        sec.append(ul);
      }
      card.append(sec);
    }
    addShare(card, d, meal, buckets.get("Mains").map((it) => it.name).slice(0, 6));
    return card;
  }

  const closedText = (m) => m.closedWhy ? `Closed for ${/^[aeiou]/i.test(m.closedWhy) ? "an" : "a"} ${m.closedWhy}` : "Closed";

  // ---- All halls: one meal at every kitchen, side by side ----
  // state.data is a frame of days; each day carries every kitchen's own day
  // (`halls`), and `meals` lists what any of them serves (for the defaults).
  function compareData(files) {
    const starts = new Set();
    for (const f of files.values()) if (f) for (const w of f.weeks) starts.add(w.start);
    const weeks = [...starts].sort().map((start) => ({ start, end: addDays(start, 6), days: [] }));
    for (const w of weeks) for (let i = 0; i < 7; i++) {
      const iso = addDays(w.start, i);
      const halls = KITCHENS.map((k) => {
        const f = files.get(k.file);
        let day = null;
        if (f) for (const fw of f.weeks) for (const x of fw.days) if (x.date === iso) day = x;
        return { k, day, data: f };
      });
      const names = new Set(halls.flatMap((h) => (h.day ? h.day.meals.filter((m) => !h.k.halls.every((x) => closedFor(m, x))).map((m) => m.name) : [])));
      w.days.push({ date: iso, weekday: parse(iso).toLocaleDateString("en-US", { weekday: "long" }), meals: [...names].map((name) => ({ name, categories: [] })), halls });
    }
    const gen = [...files.values()].filter(Boolean).map((f) => f.generated).sort();
    return { location: COMPARE.name, generated: gen[0], weeks };
  }
  // every dish of a kitchen's meal in the mains group (the ones worth comparing)
  const mainsOf = (meal) => {
    const out = [], seen = new Set();
    for (const c of meal.categories) for (const it of c.items) {
      if (seen.has(it.name) || c.staple || it.staple || it.removed) continue;
      seen.add(it.name);
      if (meal.name === "Brain Break" || (it.group || groupOf(c.name, it.name)) === "Mains") out.push(it);
    }
    return out;
  };
  // a kitchen's name and a button that opens it on this day and meal
  const kitchenHead = (k, iso) => {
    const b = el("button", "kname", k.name);
    b.title = `Open ${k.name}`;
    b.onclick = () => openKitchen(k, iso);
    return b;
  };
  function openKitchen(k, iso) {
    // Houses sharing a kitchen: the one picked last time, else the first
    let saved = null;
    try { saved = localStorage.getItem("berg.lastHall"); } catch (_) {}
    const h = k.halls.find((x) => x.id === saved) || k.halls[0];
    state.q = ""; q.value = "";
    pickHall(h, { iso, meal: state.meal });
    window.scrollTo(0, 0);
  }
  // Annenberg and the Houses mostly cook the same menu, so kitchens serving
  // the same mains are one group, the biggest first: "Every hall", or "Every
  // hall but Kirkland" and Kirkland's own. A dish that isn't in every group is
  // highlighted, so what's different stands out.
  const nameList = (names) => names.length < 3 ? names.join(" and ") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  function renderCompareDay(d, today) {
    const card = dayCard(d, today);
    card.classList.add("cmp");
    const groups = new Map(), off = [], notes = [];
    let meal0 = null;
    for (const h of d.halls) {
      const meal = h.day && mealFor(h.day);
      const shut = meal ? h.k.halls.filter((x) => closedFor(meal, x)) : [];
      if (!meal || shut.length === h.k.halls.length) { off.push(h.k.name); continue; }
      if (shut.length) notes.push(`${nameList(shut.map((x) => x.name))}: ${closedText(meal).toLowerCase()}`);
      meal0 = meal0 || meal;
      const items = mainsOf(meal);
      const sig = items.map((it) => it.name).sort().join("|");
      if (!groups.has(sig)) groups.set(sig, { items, ks: [], at: { file: h.k.file, hall: h.k.name, date: d.date, meal: meal.name } });
      groups.get(sig).ks.push(h.k);
    }
    const list = [...groups.values()].sort((a, b) => b.ks.length - a.ks.length);
    const serving = list.reduce((n, g) => n + g.ks.length, 0);
    const inAll = (name) => list.every((g) => g.items.some((it) => it.name === name));
    const box = el("div", "halls");
    for (const g of list) {
      const sec = el("section", "hallcol"), h3 = el("h3");
      const missing = d.halls.filter((h) => !off.includes(h.k.name) && !g.ks.includes(h.k)).map((h) => h.k.name);
      const missingHouses = d.halls.filter((h) => h.k.file !== "menu" && !off.includes(h.k.name) && !g.ks.includes(h.k)).map((h) => h.k.name);
      const noBerg = !g.ks.some((k) => k.file === "menu");
      if (!missing.length && serving > 1) h3.append(off.length ? "Every open hall" : "Every hall");
      else if (g.ks.length >= 4 && missing.length <= 2) h3.append(`Every hall but ${nameList(missing)}`);
      else if (noBerg && g.ks.length >= 3 && missingHouses.length <= 2) h3.append(missingHouses.length ? `Every House but ${nameList(missingHouses)}` : "Every House");
      else g.ks.forEach((k, i) => h3.append(...(i ? [", "] : []), kitchenHead(k, d.date)));
      sec.append(h3);
      if (g.items.length) {
        const ul = el("ul");
        for (const it of g.items) {
          const li = itemLi(it, null, g.ks.length === 1 ? g.at : { ...g.at, hall: g.ks.length === serving ? "Every hall" : g.at.hall });
          if (list.length > 1 && !inAll(it.name)) li.classList.add("diff");
          ul.append(li);
        }
        sec.append(ul);
      } else sec.append(el("p", "none", "Just the everyday stations"));
      box.append(sec);
    }
    if (list.length) card.append(box);
    else card.append(el("p", "none", d.meals.length ? `No ${state.meal === "Brain Break" ? "Brain Break" : state.meal.toLowerCase()} anywhere` : "No menus posted"));
    for (const n of notes) card.append(el("p", "closednote", n));
    if (off.length && list.length) card.append(el("p", "offline", `No ${state.meal === "Brain Break" ? "Brain Break" : state.meal.toLowerCase()}: ${off.join(", ")}`));
    if (list.length > 1) card.append(el("p", "offline", "Highlighted: not on every hall's menu"));
    const dishes = list.length ? list[0].items.map((it) => it.name) : [];
    addShare(card, d, { name: meal0 && meal0.name === "Brunch" ? "Brunch" : state.meal }, dishes.slice(0, 6));
    return card;
  }
  // search across every kitchen: one card per day, a section per kitchen and meal
  function renderCompareSearchDay(d, today) {
    const card = dayCard(d, today);
    // per meal, kitchens with the same hits share one section
    const meals = new Map();
    for (const h of d.halls) for (const m of h.day ? h.day.meals : []) {
      if (h.k.halls.every((x) => closedFor(m, x))) continue;
      const seen = new Set(), hits = [];
      for (const c of m.categories) for (const it of c.items) if (!it.removed && matches(it.name) && !seen.has(it.name)) { seen.add(it.name); hits.push(it); }
      if (!hits.length) continue;
      if (!meals.has(m.name)) meals.set(m.name, new Map());
      const sig = hits.map((it) => it.name).sort().join("|"), by = meals.get(m.name);
      if (!by.has(sig)) by.set(sig, { hits, ks: [] });
      by.get(sig).ks.push(h.k);
    }
    const order = [...meals.keys()].sort((a, b) => MEAL_RANK.indexOf(a) - MEAL_RANK.indexOf(b));
    for (const name of order) for (const g of meals.get(name).values()) {
      const sec = el("div", "grp"), h4 = el("h4");
      const everyHouse = KITCHENS.filter((k) => k.file !== "menu").every((k) => g.ks.includes(k));
      if (everyHouse && g.ks.length > 1) h4.append(el("span", "kname", g.ks.length === KITCHENS.length ? "Every hall" : "Every House"));
      else g.ks.forEach((k, i) => h4.append(...(i ? [", "] : []), kitchenHead(k, d.date)));
      h4.append(" · " + name);
      sec.append(h4);
      const ul = el("ul");
      const at = { file: g.ks[0].file, hall: g.ks.length > 1 ? (everyHouse ? h4.firstChild.textContent : g.ks[0].name) : g.ks[0].name, date: d.date, meal: name };
      g.hits.forEach((it) => ul.append(itemLi({ ...it, staple: false }, null, at)));
      sec.append(ul);
      card.append(sec);
    }
    return order.length ? card : null;
  }

  // every meal of a day, as [meal, kitchen] (kitchen null for a single hall)
  const mealsOf = (d) => (d.halls ? d.halls.flatMap((h) => (h.day ? h.day.meals.map((m) => [m, h.k]) : [])) : d.meals.map((m) => [m, null]));
  const countHits = (w) => {
    let n = 0;
    for (const d of w.days) for (const [m] of mealsOf(d)) for (const c of m.categories) {
      for (const it of c.items) if (matches(it.name)) n++;
    }
    return n;
  };

  // ---- Nutrition: HUDS's label for each dish, from data/nutrition.json ----
  let nutrition = null, nutLoading = null;
  const loadNutrition = () => nutLoading || (nutLoading = fetch("data/nutrition.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null)).then((j) => { nutrition = (j && j.dishes) || {}; return nutrition; })
    .catch(() => { nutLoading = null; return null; }));
  const nutBox = $("#nut");
  try { nutBox.checked = localStorage.getItem("berg.nut") === "1"; } catch (_) {}
  const num = (v) => (v == null ? "–" : Number(v).toLocaleString("en-US"));
  // the line under each dish when "Nutrition" is on
  const nutLine = (name) => {
    const n = nutBox.checked && nutrition && nutrition[name];
    return n ? `${num(n.cal)} cal` + (n.protein != null ? ` · ${num(n.protein)}g protein` : "") : "";
  };
  nutBox.onchange = () => {
    try { localStorage.setItem("berg.nut", nutBox.checked ? "1" : "0"); } catch (_) {}
    track("nutrition_toggled", { on: nutBox.checked });
    if (nutBox.checked) loadNutrition().then(() => state.data && render());
    else render();
  };
  const labelURL = (rec) => "https://www.foodpro.huds.harvard.edu/foodpro/menudetail.aspx?" + new URLSearchParams({ locationNum: "30", locationName: "Dining Hall", RecNumAndPort: rec });

  // Every hall's menu (Annenberg and the Houses), raw, for "All halls" and a
  // dish's "coming up"; fetched once a visit unless asked fresh.
  let allRaw = null;
  const fetchJSON = (file) => fetch(`data/${file}.json`, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const loadAllRaw = (fresh) => {
    if (!allRaw || fresh) {
      allRaw = Promise.all(KITCHENS.map((k) => fetchJSON(k.file).catch(() => null)))
        .then((list) => new Map(KITCHENS.map((k, i) => [k.file, list[i]])));
    }
    return allRaw;
  };
  const MEAL_RANK = ["Breakfast", "Brunch", "Lunch", "Dinner", "Brain Break", "All Day"];
  const dayLabel = (iso) => {
    const t = todayISO();
    return iso === t ? "Today" : iso === addDays(t, 1) ? "Tomorrow" : fmt(iso, { weekday: "short", month: "short", day: "numeric" });
  };
  // where the dish is served from today on, here and at the other kitchens
  function comingUp(name, where, files) {
    const t = todayISO(), out = [];
    const scan = (data, file, label) => {
      for (const w of data.weeks) for (const d of w.days) {
        if (d.date < t) continue;
        for (const m of d.meals) {
          if (file === where.file && d.date === where.date && m.name === where.meal) continue;
          if (m.categories.some((c) => c.items.some((it) => it.name === name && !it.removed))) out.push({ date: d.date, meal: m.name, label, file });
        }
      }
    };
    const here = !state.hall.compare && state.data;
    if (here) scan(here, state.hall.file, state.hall.name);
    for (const k of KITCHENS) {
      if (here && k.file === state.hall.file) continue;
      const f = files && files.get(k.file);
      if (f) scan(fixed(f, k.file), k.file, k.name);
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || MEAL_RANK.indexOf(a.meal) - MEAL_RANK.indexOf(b.meal));
  }

  const dishDlg = $("#dishDlg");
  let dishOpen = 0;
  function openDish(it, where) {
    if (!dishDlg.showModal) return;
    const token = ++dishOpen;
    $("#dishName").textContent = it.name;
    const meta = $("#dishMeta"), facts = $("#dishFacts"), more = $("#dishMore");
    meta.textContent = where ? `${where.hall} · ${dayLabel(where.date)} · ${where.meal}` : "";
    facts.replaceChildren(el("p", "dimnote", "Loading…"));
    more.replaceChildren();
    dishDlg.showModal();
    track("dish_opened", { dish: it.name.slice(0, 60), hall: state.hall.id });
    loadNutrition().then((all) => {
      if (token !== dishOpen) return;
      const n = all && all[it.name];
      facts.replaceChildren();
      if (!n) {
        facts.append(el("p", "dimnote", all ? "HUDS hasn't posted a nutrition label for this dish." : "Couldn't load nutrition. Check your connection?"));
        return;
      }
      if (n.serving) meta.textContent = (meta.textContent ? meta.textContent + " · " : "") + `per ${n.serving}`;
      const tiles = el("div", "tiles");
      for (const [v, unit, label] of [[n.cal, "", "Calories"], [n.protein, "g", "Protein"], [n.carbs, "g", "Carbs"], [n.fat, "g", "Fat"]]) {
        const t = el("div", "tile");
        const b = el("b", null, num(v));
        if (unit && v != null) b.append(el("small", null, unit));
        t.append(b, el("span", null, label));
        tiles.append(t);
      }
      facts.append(tiles);
      const minor = [["Fiber", n.fiber, "g"], ["Sugar", n.sugar, "g"], ["Sat. fat", n.satfat, "g"], ["Sodium", n.sodium, "mg"]]
        .filter(([, v]) => v != null).map(([l, v, u]) => `${l} ${num(v)}${u}`);
      if (minor.length) facts.append(el("p", "minor", minor.join(" · ")));
      const al = el("div", "allergens");
      al.append(el("h3", null, "Allergens"));
      if (n.allergens && n.allergens.length) {
        const row = el("div", "chiprow");
        n.allergens.forEach((a) => row.append(el("span", "achip", a)));
        al.append(row);
      } else al.append(el("p", "dimnote", "None listed"));
      facts.append(al);
      const link = el("a", "labellink", "Full label and ingredients on HUDS ↗");
      link.href = labelURL(n.rec);
      link.target = "_blank";
      link.rel = "noopener";
      facts.append(link);
    });
    // where else it's on this week (staples are out every day: skip them)
    if (it.staple) { more.append(el("h3", null, "Coming up"), el("p", "dimnote", "Out every day")); return; }
    const show = (files) => {
      if (token !== dishOpen) return;
      const list = comingUp(it.name, where || {}, files);
      more.replaceChildren(el("h3", null, "Coming up"));
      if (!list.length) { more.append(el("p", "dimnote", files ? "Not on any other menu in the next two weeks" : "Checking the other halls…")); return; }
      // one line per meal: the Houses mostly share a menu, so name them together
      const byMeal = new Map();
      for (const x of list) {
        const k = x.date + "|" + x.meal;
        if (!byMeal.has(k)) byMeal.set(k, { ...x, files: [], labels: [] });
        byMeal.get(k).files.push(x.file);
        byMeal.get(k).labels.push(x.label);
      }
      const houses = KITCHENS.filter((k) => k.file !== "menu").map((k) => k.file);
      const ul = el("ul", "upcoming");
      const rows = [...byMeal.values()];
      for (const x of rows.slice(0, 6)) {
        const allHouses = houses.every((f) => x.files.includes(f));
        const where = allHouses ? (x.files.includes("menu") ? "Everywhere" : "Every House")
          : x.labels.length > 2 ? `${x.labels.slice(0, 2).join(", ")} +${x.labels.length - 2}` : x.labels.join(", ");
        const li = el("li");
        const w = el("span", "where", where);
        w.title = x.labels.join(", ");
        li.append(el("span", null, `${dayLabel(x.date)} · ${x.meal}`), w);
        ul.append(li);
      }
      more.append(ul);
      if (rows.length > 6) more.append(el("p", "dimnote", `and ${rows.length - 6} more`));
    };
    if (state.hall.compare) show(state.raw);
    else { show(null); loadAllRaw().then(show); }
  }
  if (dishDlg.showModal) dishDlg.onclick = (e) => { // tap the backdrop to close
    const r = dishDlg.getBoundingClientRect();
    if (e.target === dishDlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dishDlg.close();
  };

  // ---- Breaks: a heads-up the week before, and a note while closed ----
  function breakNotice() {
    const D = state.data, t = todayISO();
    if (!D || !D.breakFrom || state.hall.compare) return null;
    const name = breakName(D.breakFrom), hall = state.hall.name;
    const back = D.reopens ? ` It's back ${fmt(D.reopens, { weekday: "long", month: "long", day: "numeric" })}.` : "";
    if (t >= D.breakFrom) {
      if (D.reopens && t >= D.reopens) return null;
      return { text: `${hall} is closed for ${name}.` + (back || " Menus will show up here once HUDS posts them."), open: true };
    }
    if ((parse(D.breakFrom) - parse(t)) / 864e5 > 7) return null;
    // the last meal before it (not counting the Brain Break snack)
    const days = D.weeks.flatMap((w) => w.days).filter((d) => d.date < D.breakFrom && d.meals.some((m) => m.name !== "Brain Break"));
    const last = days[days.length - 1];
    if (!last) return null;
    const meal = last.meals.filter((m) => m.name !== "Brain Break").pop().name.toLowerCase();
    return { text: `Last meal before ${name}: ${meal} ${last.date === t ? "today" : fmt(last.date, { weekday: "long", month: "short", day: "numeric" })}.` + back };
  }

  // above the menu: offline or stale data, and a coming or current break
  function showNotes() {
    document.querySelectorAll(".stale, .notice").forEach((n) => n.remove());
    const notes = [];
    const ageDays = (Date.now() - new Date(state.data.generated).getTime()) / 864e5;
    if (!navigator.onLine) notes.push("You're offline, so this is the menu saved on this device.");
    if (ageDays > 2) notes.push("This menu hasn't refreshed in " + Math.floor(ageDays) + " days and may be out of date.");
    if (notes.length) grid.before(el("p", "stale", notes.join(" ")));
    const b = !state.q && breakNotice();
    if (!b) return;
    const p = el("p", "notice", b.text);
    if (b.open && state.hall.group !== "Grad schools") {
      const btn = el("button", null, "See which halls are open");
      btn.onclick = () => { track("break_compare_opened", { hall: state.hall.id }); pickHall(COMPARE); };
      p.append(" ", btn);
    }
    grid.before(p);
  }

  const goWeek = (i) => { if (i >= 0 && i < state.data.weeks.length) goTo(i, 0); };
  // the day `delta` steps away, crossing into the next or previous week at the ends
  const step = (delta) => {
    const n = state.data.weeks[state.week].days.length;
    const d = state.day + delta;
    if (d >= 0 && d < n) return { week: state.week, day: d };
    if (d >= n && state.week < state.data.weeks.length - 1) return { week: state.week + 1, day: 0 };
    if (d < 0 && state.week > 0) return { week: state.week - 1, day: state.data.weeks[state.week - 1].days.length - 1 };
    return null;
  };

  function render() {
    const w = state.data.weeks[state.week];
    const today = todayISO();
    const first = state.week === 0, last = state.week === state.data.weeks.length - 1;
    range.textContent = `${fmt(w.start, { month: "short", day: "numeric" })} – ${fmt(w.end, { month: "short", day: "numeric" })}`;
    prev.disabled = first;
    next.disabled = last;
    document.body.classList.toggle("searching", !!state.q);
    for (const chip of document.querySelectorAll(".chip")) chip.classList.toggle("on", !state.q && chip.dataset.meal === state.meal);
    // keep the address bar on the current view (a plain URL on Annenberg's default one)
    const params = state.q ? { ...hallParam(), q: q.value.trim() }
      : viewKey() === auto ? hallParam() : { ...hallParam(), d: w.days[state.day].date, m: state.meal };
    const search = Object.keys(params).length ? "?" + new URLSearchParams(params) : "";
    if (search !== location.search) history.replaceState(null, "", location.pathname + search);

    const cards = w.days.map((d, i) => {
      const c = renderDay(d, today);
      if (c && i === state.day) c.classList.add("active");
      return c;
    }).filter(Boolean);
    grid.replaceChildren(...cards);
    showNotes();

    if (state.q) {
      if (!cards.length) grid.append(el("p", "empty", "No matches this week"));

      state.data.weeks.forEach((ow, i) => {
        if (i === state.week) return;
        const n = countHits(ow);
        if (!n) return;
        const p = el("p", "hint");
        const b = el("button", null, `${n} ${n === 1 ? "match" : "matches"} ${i > state.week ? "next" : "last"} week →`);
        b.onclick = () => goWeek(i);
        p.append(b);
        grid.append(p);
      });
      if (!state.hall.compare) {
        const p = el("p", "hint");
        const b = el("button", null, `Search every hall for “${q.value.trim()}” →`);
        b.onclick = () => { track("search_all_halls", { from: state.hall.id }); pickHall(COMPARE); };
        p.append(b);
        grid.append(p);
      }
    }

    // phone day strip, with the week arrows at either end (and a dot on days
    // with unsaved edits)
    const edited = new Set(edit ? changed().map(([k]) => k) : []);
    const pa = el("button", "icon", "‹"); pa.disabled = first; pa.setAttribute("aria-label", "Previous week"); pa.onclick = () => goWeek(state.week - 1);
    const na = el("button", "icon", "›"); na.disabled = last; na.setAttribute("aria-label", "Next week"); na.onclick = () => goWeek(state.week + 1);
    tabs.replaceChildren(pa, ...w.days.map((d, i) => {
      const b = el("button", "daytab" + (i === state.day ? " on" : "") + (d.date === today ? " today" : "")
        + (edited.has(fixKey(d.date, (mealFor(d) || { name: state.meal }).name)) ? " edited" : ""));
      b.setAttribute("role", "tab");
      b.append(el("span", null, d.weekday.slice(0, 3)), el("b", null, String(parse(d.date).getDate())));
      b.onclick = () => goTo(state.week, i);
      return b;
    }), na);
  }

  prev.onclick = () => goWeek(state.week - 1);
  next.onclick = () => goWeek(state.week + 1);
  allBox.onchange = () => {
    document.body.classList.toggle("showall", allBox.checked);
    try { localStorage.setItem("berg.all", allBox.checked ? "1" : "0"); } catch (_) {}
    track("show_all_toggled", { on: allBox.checked });
    render();
  };
  // the meal chips for this hall (none for a café with one all-day menu)
  function buildChips() {
    const box = $("#meals");
    box.hidden = MEALS.length < 2;
    box.replaceChildren(...MEALS.map((m) => {
      const chip = el("button", "chip", m);
      chip.dataset.meal = m;
      chip.onclick = () => { state.meal = m; wantMeal = null; state.q = ""; q.value = ""; render(); track("meal_selected", { meal: m, hall: state.hall.id }); };
      return chip;
    }));
  }

  // The hall picker is the page title: a button that opens a popover of
  // halls, grouped, in the same style as the hours popover.
  const hallBtn = $("#hallBtn"), hallMenu = $("#hallMenu");
  (() => {
    const groups = new Map();
    for (const h of HALLS) {
      if (!groups.has(h.group)) {
        const sec = el("div", "hallgrp");
        sec.append(el("h4", null, h.group), el("div", "hallopts"));
        groups.set(h.group, sec);
      }
      const opt = el("button", "hallopt", h.name);
      opt.setAttribute("role", "option");
      opt.dataset.id = h.id;
      opt.tabIndex = -1;
      opt.onclick = () => { closeHalls(true); pickHall(h); };
      groups.get(h.group).lastChild.append(opt);
    }
    // a group of one (All halls, Annenberg) is a single full-width row
    for (const sec of groups.values()) sec.lastChild.classList.toggle("one", sec.lastChild.childElementCount === 1);
    hallMenu.replaceChildren(...groups.values());
  })();
  const hallOpts = () => [...hallMenu.querySelectorAll(".hallopt")];
  function openHalls() {
    hallMenu.hidden = false;
    hallBtn.setAttribute("aria-expanded", "true");
    $("#status").open = false;
    (hallMenu.querySelector('[aria-selected="true"]') || hallOpts()[0]).focus();
  }
  function closeHalls(refocus) {
    if (hallMenu.hidden) return;
    hallMenu.hidden = true;
    hallBtn.setAttribute("aria-expanded", "false");
    if (refocus) hallBtn.focus();
  }
  hallBtn.onclick = () => (hallMenu.hidden ? openHalls() : closeHalls());
  hallBtn.onkeydown = (e) => { if (e.key === "ArrowDown") { e.preventDefault(); openHalls(); } };
  // arrows move through the halls in reading order (the Houses sit in two columns)
  hallMenu.onkeydown = (e) => {
    const opts = hallOpts(), i = opts.indexOf(document.activeElement);
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (step) { e.preventDefault(); opts[(i + step + opts.length) % opts.length].focus(); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); opts[e.key === "Home" ? 0 : opts.length - 1].focus(); }
    else if (e.key === "Escape" || e.key === "Tab") { if (e.key === "Escape") e.preventDefault(); closeHalls(e.key === "Escape"); }
  };
  document.addEventListener("click", (e) => { if (!e.target.closest(".hallpick")) closeHalls(); });

  function setHall(h) {
    state.hall = h;
    HOURS = h.hours;
    MEALS = h.meals;
    $("#hallName").textContent = h.name;
    for (const o of hallOpts()) o.setAttribute("aria-selected", String(o.dataset.id === h.id));
    const shared = h.compare ? [] : HALLS.filter((o) => o.file === h.file && o !== h).map((o) => o.name);
    $(".brand .sub").textContent = h.compare ? "Annenberg and every House, side by side" : shared.length ? `Same menu as ${shared.join(" & ")}` : "What's new each day";
    document.title = h.compare ? "All dining halls" : `${h.name} Menu`;
    document.body.classList.toggle("compare", !!h.compare);
    if (!h.compare) try { localStorage.setItem("berg.lastHall", h.id); } catch (_) {}
    buildHours();
    buildChips();
    updateStatus();
  }
  // Switching halls keeps the day and meal you're on (and any search), so you
  // can compare one meal across halls; a meal the new hall doesn't serve (the
  // cafés' all-day menu) falls back to its default, but is still the one
  // shown on switching back. `wantMeal` is that meal.
  let carry = null, wantMeal = null;
  function keepView(v) {
    pickDefaults();
    if (!v) return;
    locate(v.iso);
    if (MEALS.includes(v.meal)) state.meal = v.meal;
    wantMeal = v.meal;
  }
  function pickHall(h, view) {
    if (h === state.hall) return;
    if (edit) stopEdit();
    try { localStorage.setItem("berg.hall", h.id); } catch (_) {}
    track("hall_selected", { hall: h.id, from: state.hall.id });
    const sameFile = h.file === state.hall.file;
    const v = view || (state.data && { iso: state.data.weeks[state.week].days[state.day].date, meal: wantMeal || state.meal });
    setHall(h);
    state.open.clear();
    if (sameFile && state.data) { keepView(v); render(); return; }
    carry = v;
    state.data = state.raw = null;
    grid.replaceChildren(el("p", "loading", "Loading menu…"));
    load();
  }
  // Swipe between days on phones. The list follows the finger with the next or
  // previous day peeking in from the side. Touch events rather than pointer
  // events so we can cancel touchmove: iOS Safari ignores `pan-y pinch-zoom`,
  // so without it a slightly diagonal swipe would also scroll the page.
  const phone = matchMedia("(max-width: 860px)");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const GAP = 16;
  let sw = null, settling = false, swipedAt = 0;

  const setX = (x, ms) => {
    grid.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.3, 1)` : "";
    grid.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
  };
  // animate the list to x, then run fn and drop the transform in the same frame
  const settle = (x, fn) => {
    const ms = reduced.matches ? 0 : 240;
    settling = true;
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      grid.removeEventListener("transitionend", end);
      fn();
      setX(0);
      settling = false;
    };
    if (!ms) return end();
    grid.addEventListener("transitionend", end);
    setTimeout(end, ms + 80);
    setX(x, ms);
  };
  // render the neighbouring day beside the current one (dir 1 = next, -1 = previous)
  const peekAt = (dir) => {
    if (sw.dir === dir) return;
    if (sw.peek) sw.peek.remove();
    sw.dir = dir;
    sw.peek = null;
    sw.to = step(dir);
    if (!sw.to) return;
    const c = renderDay(state.data.weeks[sw.to.week].days[sw.to.day], todayISO());
    c.classList.add("active", "peek");
    c.style.left = `${dir * (sw.w + GAP)}px`;
    c.style.top = `${sw.off}px`;
    grid.append(c);
    sw.peek = c;
  };
  const release = (cancelled) => {
    const s = sw;
    sw = null;
    if (!s || s.axis !== "x") return;
    swipedAt = Date.now();
    const flick = Math.abs(s.vx) > 0.4 && Math.sign(s.vx) === -s.dir;
    if (!cancelled && s.to && (Math.abs(s.dx) > s.w * 0.25 || flick)) {
      settle(-s.dir * (s.w + GAP), () => {
        state.week = s.to.week;
        state.day = s.to.day;
        render();
        // keep the new day's top where the peek showed it
        if (s.off) window.scrollBy(0, -s.off);
      });
    } else {
      settle(0, () => { if (s.peek) s.peek.remove(); });
    }
  };

  document.addEventListener("touchstart", (e) => {
    if (sw) { release(true); return; } // a second finger: hand over to pinch zoom
    if (settling || e.touches.length > 1 || !phone.matches || state.q || !state.data) return;
    if (e.target.closest("input, select, .top, .daytabs, dialog")) return;
    const t = e.touches[0];
    sw = {
      x: t.clientX, y: t.clientY, lx: t.clientX, lt: e.timeStamp, vx: 0, dx: 0,
      axis: null, dir: 0, to: null, peek: null,
      w: grid.clientWidth, off: Math.max(0, -grid.getBoundingClientRect().top),
    };
  }, { passive: true });

  document.addEventListener("touchmove", (e) => {
    if (!sw) return;
    const t = e.touches[0];
    const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (!sw.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      // Mostly vertical, or the browser has already started scrolling
      // (touchmove no longer cancelable): let the page scroll, drop the swipe.
      if (Math.abs(dx) <= Math.abs(dy) || !e.cancelable) { sw = null; return; }
      sw.axis = "x";
    }
    if (e.cancelable) e.preventDefault(); // no vertical scroll mid-swipe
    peekAt(dx < 0 ? 1 : -1);
    const dt = e.timeStamp - sw.lt;
    if (dt > 0) sw.vx = 0.7 * ((t.clientX - sw.lx) / dt) + 0.3 * sw.vx;
    sw.lx = t.clientX;
    sw.lt = e.timeStamp;
    sw.dx = dx;
    // at the first or last day, resist instead of following
    setX(sw.to ? Math.max(-(sw.w + GAP), Math.min(sw.w + GAP, dx)) : dx / 4);
  }, { passive: false });

  document.addEventListener("touchend", (e) => { if (!e.touches.length) release(false); }, { passive: true });
  document.addEventListener("touchcancel", () => release(true), { passive: true });
  // don't let a swipe that ended on "+ more" also toggle it
  document.addEventListener("click", (e) => {
    if (Date.now() - swipedAt < 400) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  // tapping a day or week arrow slides the new day in from that side
  const goTo = (week, day) => {
    const dir = week !== state.week ? Math.sign(week - state.week) : Math.sign(day - state.day);
    state.week = week;
    state.day = day;
    render();
    if (dir && phone.matches && !reduced.matches && !state.q && grid.animate) {
      grid.animate([{ transform: `translateX(${dir * 28}px)`, opacity: 0 }, { transform: "none", opacity: 1 }],
        { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" });
    }
  };

  let timer, searchTimer, lastSearch = "";
  // one menu_searched per search, once typing has paused for a while
  const trackSearch = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (!state.q || state.q === lastSearch || !state.data) return;
      lastSearch = state.q;
      track("menu_searched", { query: state.q.slice(0, 60), results: countHits(state.data.weeks[state.week]), hall: state.hall.id });
    }, 1500);
  };
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { state.q = q.value.trim().toLowerCase(); render(); trackSearch(); }, 120); };
  q.onkeydown = (e) => { if (e.key === "Escape") { q.value = ""; state.q = ""; render(); q.blur(); } };

  // Keyboard: ←/→ change day on phones and week on desktop (where the whole
  // week is on screen), / jumps to search, 1–4 pick a meal.
  document.addEventListener("keydown", (e) => {
    if (!state.data || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (e.target.closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]")) return;
    if (e.key === "/") { e.preventDefault(); q.focus(); return; }
    if (/^[1-4]$/.test(e.key)) { const c = document.querySelectorAll(".chip")[Number(e.key) - 1]; if (c) c.click(); return; }
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !state.q) {
      e.preventDefault();
      const dir = e.key === "ArrowLeft" ? -1 : 1;
      if (!phone.matches && !state.hall.compare) return goWeek(state.week + dir);
      const to = step(dir);
      if (to) goTo(to.week, to.day);
    }
  });

  // ?h= wins, then the hall picked last time on this device, then Annenberg
  let saved = null;
  try { saved = localStorage.getItem("berg.hall"); } catch (_) {}
  setHall(hallById(new URLSearchParams(location.search).get("h")) || hallById(saved) || DEFAULT_HALL);
  setInterval(updateStatus, 30e3);
  // Coming back to the page (often the installed app, left open overnight):
  // re-fetch if the data is old, move on to the new default view if the user
  // was still on the old one, and redraw so "Today" is right.
  let loadedAt = 0;
  const resume = () => {
    updateStatus();
    if (!state.data) return;
    if (Date.now() - loadedAt > 30 * 60e3) return load();
    if (viewKey() === auto) pickDefaults();
    render();
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) resume(); });
  addEventListener("pageshow", (e) => { if (e.persisted) resume(); });
  addEventListener("online", () => { if (state.data) load(); });
  document.addEventListener("click", (e) => { if (!e.target.closest("#status")) $("#status").open = false; });

  const ua = navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "ios"
    : /Android/.test(ua) ? "android" : null;

  // add-to-home-screen: a corner button, hidden once running as an installed app
  const homeBtn = $("#homeBtn"), homeDlg = $("#homeDlg"), installBtn = $("#installBtn");
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (!standalone && homeDlg.showModal) {
    homeBtn.hidden = false;
    // show only this device's steps; desktops see both
    if (os) homeDlg.querySelectorAll("section").forEach((s) => { s.hidden = s.dataset.os !== os; });
    homeBtn.onclick = () => { homeDlg.showModal(); track("home_screen_help_opened", { os: os || "desktop" }); };
    homeDlg.onclick = (e) => { // tap the backdrop to close
      const r = homeDlg.getBoundingClientRect();
      if (e.target === homeDlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) homeDlg.close();
    };
    // Chrome/Android can install directly
    let deferred;
    addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; installBtn.hidden = false; });
    installBtn.onclick = async () => {
      if (!deferred) return;
      deferred.prompt();
      await deferred.userChoice;
      deferred = null; installBtn.hidden = true; homeDlg.close();
    };
    addEventListener("appinstalled", () => { homeBtn.hidden = true; homeDlg.close(); track("app_installed"); });
  }

  // The old michael-han.com/berg/ address redirects here with ?moved=1: ask
  // those visitors to bookmark the new address (every time, until they do).
  // render() rewrites the URL, which drops the flag.
  const movedDlg = $("#movedDlg");
  if (new URLSearchParams(location.search).has("moved") && movedDlg.showModal) {
    movedDlg.querySelectorAll(".step").forEach((p) => { p.hidden = p.dataset.os !== (os || "desktop"); });
    if (/Mac/.test(navigator.platform || ua)) $("#modKey").textContent = "⌘";
    $("#movedHome").onclick = () => { movedDlg.close(); homeDlg.showModal(); };
    movedDlg.onclick = (e) => { // tap the backdrop to close
      const r = movedDlg.getBoundingClientRect();
      if (e.target === movedDlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) movedDlg.close();
    };
    movedDlg.showModal();
  }

  // First load: a ?d=&m=&q= link wins over the default view.
  function initialView() {
    pickDefaults();
    const p = new URLSearchParams(location.search);
    const m = MEALS.find((x) => x.toLowerCase() === (p.get("m") || "").toLowerCase());
    if (p.get("d") && dayData(p.get("d"))) locate(p.get("d"));
    if (m) state.meal = m;
    if (p.get("q")) { q.value = p.get("q"); state.q = q.value.trim().toLowerCase(); }
  }

  // Fixes. Editors (anyone with the password) correct what HUDS got wrong:
  // drop a dish or add one. Fixes are kept by a small
  // Cloudflare Worker (worker/), keyed "<file>|<date>|<meal>", and laid over
  // the scraped menu here, so the daily re-scrape doesn't undo them. The Worker
  // checks the password, so saving is live for everyone at once.
  const FIXES_API = "https://bergmenu-fixes.combatrobotics.workers.dev";
  const FIX_GROUPS = [["Mains", "Main"], ["Sides", "Side"], ["Soup", "Soup"], ["Dessert", "Dessert"],
    ["Pizza & sandwiches", "Pizza"], ["Breakfast", "Breakfast"]];
  let fixes = { updated: "", fixes: {} }, edit = null;
  const fixKey = (iso, meal) => `${state.hall.file}|${iso}|${meal}`;
  const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const stored = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
  const savedFix = (fk) => fixes.fixes[fk] || null;
  // the password, kept on an editor's device once it's unlocked
  const password = () => { const p = stored("berg.editor"); return typeof p === "string" ? p : null; };
  const api = (path, body) => fetch(FIXES_API + path, body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  } : { cache: "no-store" });
  const fixFor = (fk) => (edit && edit.draft.has(fk) ? edit.draft.get(fk) : savedFix(fk));
  // a fix as it's saved: no empty parts, null when there's nothing left
  const tidy = (f) => {
    if (!f) return null;
    const o = {};
    if (f.remove && f.remove.length) o.remove = [...new Set(f.remove)].sort();
    if (f.add && f.add.length) o.add = f.add;
    return Object.keys(o).length ? o : null;
  };
  const changed = () => [...edit.draft].filter(([k, f]) => JSON.stringify(tidy(f)) !== JSON.stringify(tidy(savedFix(k))));

  // the menu with fixes applied; while editing, removed dishes stay (struck out)
  function applyFixes(raw, file = state.hall.file) {
    const data = structuredClone(raw);
    const key = (iso, meal) => `${file}|${iso}|${meal}`;
    for (const w of data.weeks) for (const d of w.days) {
      // a meal HUDS didn't post, given dishes
      for (const name of MEALS) {
        const f = fixFor(key(d.date, name));
        if (f && !d.meals.some((m) => m.name === name) && f.add && f.add.length) d.meals.push({ name, categories: [] });
      }
      for (const m of d.meals) {
        const f = fixFor(key(d.date, m.name));
        if (!f) continue;
        const rm = new Set(f.remove);
        for (const c of m.categories) {
          c.items = edit ? c.items.map((it) => (rm.has(it.name) ? { ...it, removed: true } : it)) : c.items.filter((it) => !rm.has(it.name));
        }
        if (f.add && f.add.length) m.categories.push({ name: "Added", staple: false, items: f.add.map((a) => ({ name: a.name, tags: [], staple: false, group: a.group, added: true })) });
      }
    }
    return data;
  }
  // a file's menu with the saved fixes, kept until they change
  let fixedCache = new WeakMap();
  const fixed = (raw, file) => {
    if (edit) return applyFixes(raw, file);
    if (!fixedCache.has(raw)) fixedCache.set(raw, applyFixes(raw, file));
    return fixedCache.get(raw);
  };
  const fixAll = (files) => new Map([...files].map(([file, raw]) => [file, raw && fixed(raw, file)]));
  const withFixes = (raw) => (state.hall.compare ? compareData(fixAll(raw)) : applyFixes(raw));
  const refresh = () => { fixedCache = new WeakMap(); if (state.raw) { state.data = withFixes(state.raw); render(); } updateBar(); };

  // the menu shows without fixes if the Worker is slow or down (or offline)
  const loadFixes = () => Promise.race([
    api("/fixes").then((r) => (r.ok ? r.json() : null)),
    new Promise((r) => setTimeout(r, 3000)),
  ]).catch(() => null).then((f) => { if (f && f.fixes) { fixes = f; fixedCache = new WeakMap(); } });

  // an edit to one meal's fix, from what's in force now
  function change(fk, fn, rerender = true) {
    const cur = fixFor(fk) || {};
    const f = { remove: [...(cur.remove || [])], add: [...(cur.add || [])] };
    fn(f);
    edit.draft.set(fk, f);
    rerender ? refresh() : updateBar();
  }
  // at the top of each card while editing: add a dish
  function editBox(fk) {
    const box = el("div", "editbox");
    box.dataset.fk = fk;
    const row = el("form", "addrow");
    const name = el("input");
    name.placeholder = "Add a dish";
    name.maxLength = 120;
    name.setAttribute("aria-label", "Add a dish");
    const grp = el("select");
    grp.setAttribute("aria-label", "Section");
    for (const [g, label] of FIX_GROUPS) grp.append(new Option(label, g, false, g === edit.group));
    name.enterKeyHint = "done";
    const add = el("button", "add", "Add");
    row.append(name, grp, add);
    row.onsubmit = (e) => {
      e.preventDefault();
      const n = name.value.trim();
      if (!n) return;
      edit.group = grp.value;
      edit.refocus = fk;
      change(fk, (f) => { f.add = f.add.filter((a) => a.name !== n); f.add.push({ name: n, group: grp.value }); f.remove = f.remove.filter((r) => r !== n); });
    };
    box.append(row);
    return box;
  }

  const editBar = $("#editBar"), editMsg = $("#editMsg"), editSave = $("#editSave"), editDiscard = $("#editDiscard");
  let barTimer;
  function updateBar() {
    if (!edit) return;
    const n = changed().length;
    editMsg.textContent = n ? `${n} ${n === 1 ? "meal" : "meals"} changed` : "Tap × to remove a dish";
    editDiscard.hidden = !n;
    editSave.hidden = false;
    editSave.textContent = n ? "Save" : "Done";
    // after "Add", stay in that card's box to add the next dish
    if (edit.refocus) {
      const box = grid.querySelector(`.editbox[data-fk="${CSS.escape(edit.refocus)}"]`);
      edit.refocus = null;
      if (box) box.querySelector("input").focus();
    }
  }
  function startEdit() {
    clearTimeout(barTimer);
    edit = { draft: new Map(), group: "Mains", refocus: null };
    document.body.classList.add("editing");
    editBar.hidden = false;
    refresh();
  }
  function stopEdit(msg) {
    edit = null;
    document.body.classList.remove("editing");
    refresh();
    editBar.hidden = !msg;
    if (!msg) return;
    editMsg.textContent = msg;
    editSave.hidden = editDiscard.hidden = true;
    barTimer = setTimeout(() => { editBar.hidden = true; }, 5000);
  }
  editDiscard.onclick = () => stopEdit();
  editSave.onclick = async () => {
    const ch = changed();
    if (!ch.length) return stopEdit();
    editSave.disabled = true;
    editMsg.textContent = "Saving…";
    try {
      const r = await api("/fixes", { password: password(), fixes: Object.fromEntries(ch.map(([k, f]) => [k, tidy(f)])) });
      const res = await r.json().catch(() => ({}));
      if (r.status === 401) { store("berg.editor", null); throw new Error("the password has changed, unlock again"); }
      if (!r.ok) throw new Error(res.error || r.status);
      fixes = res;
    } catch (e) {
      editMsg.textContent = `Couldn't save (${e.message})`;
      editSave.disabled = false;
      return;
    }
    editSave.disabled = false;
    stopEdit("Saved. It's live for everyone.");
  };

  // unlocking: the Worker checks the password
  const editDlg = $("#editDlg"), editPw = $("#editPw"), editErr = $("#editErr");
  async function unlock(pw) {
    const r = await api("/unlock", { password: pw }).catch(() => null);
    if (!r) throw new Error("Couldn't reach the server. Try again?");
    if (r.status === 401) throw new Error("Wrong password");
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Couldn't unlock (" + r.status + ")");
    return pw;
  }
  $("#editBtn").onclick = () => {
    if (edit) return;
    if (password()) return startEdit();
    editErr.hidden = true;
    editPw.value = "";
    editDlg.showModal();
  };
  $("#editCancel").onclick = () => editDlg.close();
  $("#editForm").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector(".install");
    b.disabled = true;
    try {
      store("berg.editor", await unlock(editPw.value));
      editDlg.close();
      startEdit();
    } catch (err) {
      editErr.textContent = err.message;
      editErr.hidden = false;
      editPw.select();
    }
    b.disabled = false;
  };

  let firstLoad = true;
  function load() {
    const hall = state.hall;
    const got = hall.compare
      ? loadAllRaw(true).then((m) => { if (![...m.values()].some(Boolean)) throw new Error("offline?"); return m; })
      : fetchJSON(hall.file);
    return Promise.all([got, loadFixes()])
      .then(([raw]) => {
        if (hall.file !== state.hall.file) return; // switched hall meanwhile
        const old = state.data;
        const wasDefault = old && viewKey() === auto;
        const viewing = old && old.weeks[state.week].days[state.day].date;
        state.raw = raw;
        const data = state.data = withFixes(raw);
        loadedAt = Date.now();
        if (!old && firstLoad) initialView();
        else if (!old) { keepView(carry); carry = null; }
        else if (wasDefault || !locate(viewing)) pickDefaults();
        firstLoad = false;
        render();
        updateStatus();
        const t = new Date(data.generated);
        $("#updated").textContent = "Updated " + t.toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        if (data.source) $("#source").href = data.source;
      })
      .catch((e) => { if (!state.data && hall.file === state.hall.file) grid.replaceChildren(el("p", "empty", "Couldn't load the menu (" + e.message + ")")); });
  }
  load();
  // the labels: now if "Nutrition" is on, else once the page is idle, so a tap opens at once
  if (nutBox.checked) loadNutrition().then(() => state.data && render());
  else setTimeout(() => (window.requestIdleCallback || setTimeout)(() => loadNutrition()), 3000);

  // offline support (sw.js); failing to register just means no offline
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
