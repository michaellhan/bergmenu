#!/usr/bin/env python3
"""Scrape the HUDS menus for this week and next: Annenberg into data/menu.json,
every other kitchen in KITCHENS into data/<id>.json, and each dish's nutrition
label (calories, macros, allergens) into data/nutrition.json.

Stdlib only. Run:  python3 scrape.py
"""
import collections
import datetime as dt
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from zoneinfo import ZoneInfo

FOODPRO = "https://www.foodpro.huds.harvard.edu/foodpro/"
BASE = FOODPRO + "shtmenu.aspx"
PARAMS = {
    "sName": "HARVARD UNIVERSITY DINING SERVICES",
    "locationName": "Dining Hall",
    "naFlag": "1",
    "WeeksMenus": "This Week's Menus",
    "myaction": "read",
}
# FoodPro calls nearly every kitchen "Dining Hall"; which number feeds which
# House comes from the "Menu Offerings" links on HUDS's Dining Houses page
# (https://www.dining.harvard.edu/undergraduate-dining/dining-houses).
# Houses sharing a kitchen share a file; app.js maps each House to its file.
KITCHENS = [
    # (file id, FoodPro locationNum, name)
    ("menu", "30", "Annenberg"),
    ("adams", "09", "Adams"),
    ("cabot-pfoho", "05", "Cabot & Pforzheimer"),
    ("currier", "38", "Currier"),
    ("dunster-mather", "07", "Dunster & Mather"),
    ("eliot", "80", "Eliot"),
    ("kirkland", "14", "Kirkland"),
    ("leverett", "16", "Leverett"),
    ("lowell-quincy-winthrop", "17", "Lowell, Quincy & Winthrop"),
    # grad school cafés: weekdays, one all-day menu (GSAS: lunch and dinner)
    ("hls", "70", "HLS Café"),
    ("hks", "56", "HKS"),
    ("gsd", "41", "GSD"),
    ("gsas", "04", "GSAS Commons"),
    ("sec", "57", "SEC"),
]
TZ = ZoneInfo("America/New_York")
DATA = Path(__file__).parent / "data"
WEEKS_AHEAD = 1  # this week + N more
# A kitchen whose posted menus stop at least this many days before the end of
# the scraped range has gone on break (HUDS always posts next week in term).
# Then we look this many days further ahead for the day it reopens.
BREAK_DAYS = 3
REOPEN_LOOKAHEAD = 28
# Nutrition labels are cached here by dish name, so each recipe's label is
# fetched once; a dish not seen on any menu for this long is dropped.
NUTRITION = DATA / "nutrition.json"
NUTRITION_KEEP_DAYS = 120
# HUDS posts a closure as a dish ("Kirkland House Closed for Special Event");
# these say which halls (app.js ids) it closes. No hall named means the kitchen.
CLOSED = re.compile(r"\b(?:house|hall)\s+closed\b|^closed\s+(?:for|today|until)\b", re.I)
CLOSED_HALLS = {
    "adams": "adams", "cabot": "cabot", "currier": "currier", "dunster": "dunster",
    "eliot": "eliot", "kirkland": "kirkland", "leverett": "leverett", "lowell": "lowell",
    "mather": "mather", "pforzheimer": "pfoho", "pfoho": "pfoho", "quincy": "quincy",
    "winthrop": "winthrop", "memorial hall": "annenberg", "annenberg": "annenberg",
}

# Stations whose contents are essentially the same every day. Items in these
# categories are flagged as staples (hidden by default on the site).
STAPLE_CATEGORIES = {
    "salad bar", "sand/ deli", "from the grill", "gut health station",
    "brown rice station", "fresh fruit", "bagel", "build your own",
    "featured special bar", "bread choices",
}
# An item is also a staple if it shows up in the same meal on every day that
# meal is served, or all but this many (when the week has enough data to judge).
# Sunday brunch replaces breakfast and lunch, so those run 6 days, dinner 7.
STAPLE_MISSING_DAYS = 1
# The grad cafés open weekdays only, often for fewer than 5 days of a posted
# week, so they're judged over both weeks at once: an item is a staple if it's
# there on at least this share of the days its meal is served. Their build-
# your-own and grab-and-go stations are always the same.
CAFES = {"70", "56", "41", "04", "57"}
CAFE_STAPLE_SHARE = 0.6
CAFE_STAPLE_CATEGORIES = {"craft bowls", "special bar", "misc", "miscellaneous"}
MEAL_ORDER = ["Breakfast", "Brunch", "Lunch", "Dinner", "Brain Break", "All Day"]
ACRONYMS = {"BBQ", "BLT", "HKS", "HLS", "GSD", "SEC", "GSAS", "AS", "V", "VG"}
NAME_LIMIT = 60  # FoodPro's recipe-name field width
# HUDS's typos and shorthand, fixed wherever they turn up (so a new dish with
# the same typo is fixed too). Whole words or phrases, case-sensitive.
WORD_FIXES = {
    "Apriocot": "Apricot", "Artisnal": "Artisanal", "Bbq": "BBQ", "Brusselsprout": "Brussels Sprout",
    "Bulgar": "Bulgur", "Bulger": "Bulgur", "Carmelized": "Caramelized", "Carribean": "Caribbean",
    "CheeseBreakfast": "Cheese Breakfast", "Chefs": "Chef's", "Chice": "Chive", "Currried": "Curried",
    "De Gallo": "de Gallo", "Eggpant": "Eggplant", "Godess": "Goddess", "Greenbeans": "Green Beans",
    "Huds": "HUDS", "Lhamb": "Lamb", "Low fat": "Low Fat", "Mediteranean": "Mediterranean",
    "Monteray": "Monterey", "Morrocan": "Moroccan", "PepperPaste": "Pepper Paste", "Piccatta": "Piccata",
    "Potsticker's": "Potstickers", "Rost": "Roasted", "SLiced": "Sliced", "Saandwich": "Sandwich",
    "Sausaqe": "Sausage", "Shwarma": "Shawarma", "Sigeumch": "Sigeumchi", "Soft serve": "Soft Serve",
    "StirFry": "Stir Fry", "Stirfry": "Stir Fry", "SwissWheat": "Swiss on Wheat", "Veija": "Vieja",
    "Vegetabls": "Vegetables", "Vianaigrette": "Vinaigrette", "Zaatar": "Za'atar",
    "burger": "Burger", "dressing": "Dressing", "kimchi": "Kimchi", "power blend": "Power Blend", "sandwich": "Sandwich",
    "Egg nog": "Eggnog", "Caper's": "Capers",
}
WORD_FIX = re.compile(r"\b(?:" + "|".join(map(re.escape, WORD_FIXES)) + r")\b")
# HUDS sometimes lists the same dish under different names in one meal; map
# each variant to one name so it shows once. Also the one-off garbled names.
# Keys are as they stand after the word fixes in tidy().
ALIASES = {
    "Hard Cooked Eggs - Cage Free": "Cage Free Hard Boiled Eggs",
    "Hard Cooked Eggs": "Cage Free Hard Boiled Eggs",
    "Breakfast Egg Sand with Bacon": "Breakfast Egg Sandwich with Bacon",
    "Broth, Vegetarian Pho": "Vegetarian Pho Broth",
    "Fasolakia Latheria (Greek style Green Bean )": "Fasolakia Latheria (Greek Style Green Beans)",
    "Hood 1% Milk 8z": "Hood 1% Milk (8 oz)",
    "Italian Lite Dressing (pc)": "Italian Lite Dressing",
    "Milk Whole 8oz": "Whole Milk (8 oz)",
    "Plant Based Chorizo Crumbles vegan": "Vegan Chorizo Crumbles",
    "Roasted Veggies for 177048": "Roasted Veggies",
    "Sauce for Buffalo": "Buffalo Sauce",
    "Soup Veg Lge": "Large Vegetable Soup",
}


def menu_url(loc: str, d: dt.date) -> str:
    q = dict(PARAMS, locationNum=loc, dtdate=f"{d.month}/{d.day}/{d.year}")
    return BASE + "?" + urllib.parse.urlencode(q)


def long_url(loc: str, d: dt.date, meal: str) -> str:
    """The long menu of one meal ('Lunch Menu'): the same dishes, with recipe numbers."""
    q = {k: v for k, v in PARAMS.items() if k != "myaction"}
    q.update(locationNum=loc, dtdate=f"{d.month}/{d.day}/{d.year}", mealName=meal)
    return FOODPRO + "longmenucopy.aspx?" + urllib.parse.urlencode(q)


def label_url(rec: str) -> str:
    """A recipe's nutrition label; any kitchen and date show the same one."""
    return FOODPRO + "menudetail.aspx?" + urllib.parse.urlencode(
        {"locationNum": "30", "locationName": "Dining Hall", "RecNumAndPort": rec})


def fetch(url: str, tries: int = 4) -> str:
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "bergmenu/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("latin-1")
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 * (i + 1))
    raise RuntimeError(f"failed to fetch {url}: {last}")


def clean(s: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(s).replace("\xa0", " ")).strip()


def tidy(name: str) -> str:
    """Fix a recipe name's typos and shorthand: 'Fruit, Bananas' -> 'Bananas'."""
    name = WORD_FIX.sub(lambda m: WORD_FIXES[m[0]], name)
    name = re.sub(r"\bw/\s*", "with ", name)
    name = re.sub(r"(?<=\s)&(?=\S)", "& ", name)  # "Turkey &Swiss"
    name = re.sub(r"^Fruit,\s*", "", name)
    # small words mid-name in lower case: "Broccoli And Cheddar Soup"
    name = re.sub(r"(?<=\S )(And|Or|Of|With|In|On|The|To|For|At)(?= \S)", lambda w: w[0].lower(), name)
    return ALIASES.get(name, name)


def display_name(raw: str) -> "tuple[str, bool]":
    """A recipe name as FoodPro gives it -> (the name the site shows, halal?)."""
    name, halal = clean(raw), False
    if re.search(r"\(\s*H\s*\)\s*$", name):
        name, halal = re.sub(r"\s*\(\s*H\s*\)\s*$", "", name), True
    # FoodPro silently cuts recipe names at 60 chars; mark the cut.
    if len(name) >= NAME_LIMIT:
        name = name.rstrip(" &,/-") + "…"
    # some kitchens type parts of names in capitals ("STIR FRY LO MEIN")
    name = re.sub(r"\b[A-Z]{2,}\b", lambda w: w[0] if w[0] in ACRONYMS else w[0].capitalize(), name)
    return tidy(name), halal


def closed_halls(name: str) -> "list[str]":
    """'Dunster House Closed for Special Event' -> ['dunster']; no hall named -> ['all']."""
    low = name.lower()
    return sorted({v for k, v in CLOSED_HALLS.items() if re.search(r"\b" + k + r"\b", low)}) or ["all"]


def parse_day(page: str) -> list[dict]:
    """Return [{name, categories: [{name, items: [{name, tags}]}]}] for one day."""
    meals = []
    parts = re.split(r'mealName=([A-Za-z+]+)"', page)
    # the grad cafés post one all-day menu with no meal links
    if len(parts) == 1 and "shortmenucats" in page:
        parts = ["", "All Day", page]
    for i in range(1, len(parts), 2):
        meal = clean(parts[i].replace("+", " ")).replace(" Menu", "").title()
        meal = {"Dinnner": "Dinner", "Fly By": "Fly-By"}.get(meal, meal)
        body = parts[i + 1]
        cats: "collections.OrderedDict[str, list]" = collections.OrderedDict()
        cur = None
        closed: "set[str]" = set()
        reason = ""
        pat = re.compile(
            r"shortmenucats\"><span[^>]*>--\s*(.*?)\s*--</span>"
            r"|shortmenurecipes'><span[^>]*>(.*?)</span>(.*?)</table>",
            re.S,
        )
        for m in pat.finditer(body):
            if m.group(1) is not None:
                cur = clean(m.group(1))
                cats.setdefault(cur, [])
                continue
            name, halal = display_name(m.group(2))
            tail = m.group(3)
            if CLOSED.search(name):
                closed.update(closed_halls(name))
                why = re.search(r"\bclosed\s+for\s+(?:an?\s+)?(.+?)(?:\s+in\s+(?:the\s+)?yard)?$", name, re.I)
                if why:
                    reason = why[1].lower()
                continue
            tags = []
            if "vgn.gif" in tail:
                tags.append("vegan")
            elif "veg.gif" in tail:
                tags.append("vegetarian")
            if halal:
                tags.append("halal")
            if cur is None:
                cur = "Other"
                cats.setdefault(cur, [])
            if name and name not in {x["name"] for x in cats[cur]}:
                cats[cur].append({"name": name, "tags": tags})
        meals.append({
            "name": meal,
            "categories": [{"name": c, "items": v} for c, v in cats.items() if v],
        })
        if closed:
            meals[-1]["closed"] = sorted(closed)
            if reason:
                meals[-1]["closedWhy"] = reason
    meals.sort(key=lambda m: MEAL_ORDER.index(m["name"]) if m["name"] in MEAL_ORDER else 99)
    return meals


def unhalal(name: str) -> str:
    """'Halal Meatballs in Marinara Sauce' -> 'meatballs in marinara sauce'."""
    return re.sub(r"\s+", " ", re.sub(r"\bhalal\b", "", name, flags=re.I)).strip().lower()


def mark_halal_dupes(meals: list[dict]) -> None:
    """The 'Halal' station repeats entrees listed elsewhere, sometimes as
    'Halal <dish>'; fold them into the regular dish and tag it halal."""
    for meal in meals:
        halal = next((c for c in meal["categories"] if c["name"].lower() == "halal"), None)
        if not halal:
            continue
        others = {unhalal(it["name"]): it for c in meal["categories"] if c is not halal for it in c["items"]}
        keep = []
        for it in halal["items"]:
            if unhalal(it["name"]) in others:
                o = others[unhalal(it["name"])]
                if "halal" not in o["tags"]:
                    o["tags"].append("halal")
            else:
                if "halal" not in it["tags"]:
                    it["tags"].append("halal")
                keep.append(it)
        halal["items"] = keep
        if not keep:
            meal["categories"].remove(halal)


def split_brain_break(meals: list[dict]) -> None:
    """FoodPro lists the late-night Brain Break as a station inside dinner;
    give it its own meal."""
    items = []
    for meal in meals:
        for c in [c for c in meal["categories"] if c["name"].lower() == "brain break"]:
            meal["categories"].remove(c)
            items += [it for it in c["items"] if it["name"] not in {x["name"] for x in items}]
    if items:
        meals.append({"name": "Brain Break", "categories": [{"name": "Brain Break", "items": items}]})


def merge_brunch(meals: list[dict]) -> list[dict]:
    """Sunday's continental breakfast and lunch are one brunch menu: fold them
    together, the Brunch station first."""
    by = {m["name"]: m for m in meals}
    if "Breakfast" not in by or "Lunch" not in by:
        return meals
    cats: "collections.OrderedDict[str, list]" = collections.OrderedDict()
    for c in by["Lunch"]["categories"] + by["Breakfast"]["categories"]:
        have = cats.setdefault(c["name"], [])
        have += [it for it in c["items"] if it["name"] not in {x["name"] for x in have}]
    order = sorted(cats, key=lambda n: n.lower() != "brunch")
    brunch = {"name": "Brunch", "categories": [{"name": n, "items": cats[n]} for n in order]}
    closed = sorted(set(by["Breakfast"].get("closed", [])) | set(by["Lunch"].get("closed", [])))
    if closed:
        brunch["closed"] = closed
        why = by["Breakfast"].get("closedWhy") or by["Lunch"].get("closedWhy")
        if why:
            brunch["closedWhy"] = why
    rest = [m for m in meals if m["name"] not in ("Breakfast", "Lunch")]
    return sorted([brunch] + rest, key=lambda m: MEAL_ORDER.index(m["name"]) if m["name"] in MEAL_ORDER else 99)


def flag_staples(days: list[dict], cafe: bool = False) -> None:
    """Flag items that are the same every day so the site can hide them."""
    staple_cats = STAPLE_CATEGORIES | (CAFE_STAPLE_CATEGORIES if cafe else set())
    counts: dict[tuple[str, str], int] = collections.Counter()
    meal_days: dict[str, int] = collections.Counter()
    for d in days:
        for meal in d["meals"]:
            meal_days[meal["name"]] += 1
            seen = set()
            for c in meal["categories"]:
                for it in c["items"]:
                    seen.add((meal["name"], it["name"]))
            for k in seen:
                counts[k] += 1
    # Anything that is a staple somewhere (e.g. a breakfast staple that shows
    # up under weekend brunch) is treated as a staple everywhere.
    staple_names = set()
    for (meal_name, item_name), c in counts.items():
        n = meal_days[meal_name]
        if cafe and n >= 3 and c >= n * CAFE_STAPLE_SHARE:
            staple_names.add(item_name)
        elif n >= 5 and c >= n - STAPLE_MISSING_DAYS:
            staple_names.add(item_name)
    for d in days:
        for meal in d["meals"]:
            for c in meal["categories"]:
                if c["name"].lower() in staple_cats:
                    staple_names.update(it["name"] for it in c["items"])
    for d in days:
        for meal in d["meals"]:
            for c in meal["categories"]:
                c["staple"] = c["name"].lower() in staple_cats
                for it in c["items"]:
                    # Brain Break is one small spread; never hide any of it.
                    it["staple"] = meal["name"] != "Brain Break" and (c["staple"] or it["name"] in staple_names)


def build(loc: str, name: str, dates: list[dt.date], pages: list[str], today: dt.date) -> dict:
    weeks = []
    for w in range(WEEKS_AHEAD + 1):
        days = []
        for d, page in zip(dates[w * 7:(w + 1) * 7], pages[w * 7:(w + 1) * 7]):
            meals = parse_day(page)
            mark_halal_dupes(meals)
            split_brain_break(meals)
            if d.weekday() == 6:
                meals = merge_brunch(meals)
            days.append({
                "date": d.isoformat(),
                "weekday": d.strftime("%A"),
                "meals": meals,
                "url": menu_url(loc, d),
            })
        if loc not in CAFES:
            flag_staples(days)
        # this week stays even with nothing posted (a break), so the site
        # still has days to show; a later empty week is dropped
        if w == 0 or any(d["meals"] for d in days):
            weeks.append({"start": days[0]["date"], "end": days[-1]["date"], "days": days})
    if loc in CAFES:
        flag_staples([d for w in weeks for d in w["days"]], cafe=True)
    return {
        "location": name,
        "generated": dt.datetime.now(TZ).isoformat(timespec="seconds"),
        "source": menu_url(loc, today),
        "until": dates[-1].isoformat(),
        "weeks": weeks,
    }


def has_menu(page: str) -> bool:
    return "shortmenurecipes" in page


def looks_ok(page: str) -> bool:
    """A FoodPro day page as we know it: a menu, or its 'No Data Available'."""
    return has_menu(page) or "No Data Available" in page


def break_start(dates: list[dt.date], pages: list[str]) -> "dt.date | None":
    """The first day of a break the scraped range ends in, else None."""
    last = max((i for i, p in enumerate(pages) if has_menu(p)), default=-1)
    if len(dates) - 1 - last < BREAK_DAYS:
        return None
    return dates[last + 1]


def find_reopening(loc: str, after: dt.date, ex: ThreadPoolExecutor) -> "dt.date | None":
    """The first day after `after` with a menu posted, a week at a time."""
    for w in range(0, REOPEN_LOOKAHEAD, 7):
        days = [after + dt.timedelta(days=w + i + 1) for i in range(7)]
        pages = list(ex.map(lambda d: fetch(menu_url(loc, d)), days))
        for d, page in zip(days, pages):
            if has_menu(page):
                return d
    return None


# --- nutrition -------------------------------------------------------------

def parse_long(page: str) -> "list[tuple[str, str]]":
    """[(dish name as the site shows it, FoodPro recipe number)] from a long menu."""
    out = []
    for rec, raw in re.findall(r"RecNumAndPort=([0-9A-Za-z*]+)'[^>]*>(.*?)</a>", page, re.S):
        out.append((display_name(raw)[0], rec))
    return out


NUTRIENTS = [  # (key, label on the HUDS label, unit)
    ("fat", r"Total Fat", "g"), ("satfat", r"Saturated Fat", "g"), ("carbs", r"Total Carbohydrate\.?", "g"),
    ("fiber", r"Dietary Fiber", "g"), ("sugar", r"Total Sugars", "g"), ("protein", r"Protein", "g"),
    ("chol", r"Cholesterol", "mg"), ("sodium", r"Sodium", "mg"),
]


def parse_label(page: str) -> "dict | None":
    """A HUDS nutrition label -> {serving, cal, protein, carbs, fat, ..., allergens}."""
    cal = re.search(r'nutfactscaloriesval"[^>]*>\s*([\d.]+)', page)
    if not cal:
        return None
    text = clean(re.sub(r"<[^>]+>", " ", page[page.find("nutfactsservsize"):]))
    out: dict = {}
    serv = re.findall(r'class="nutfactsservsize">([^<]*)<', page)
    if len(serv) > 1 and clean(serv[1]):
        out["serving"] = re.sub(r"\bozl\b", "fl oz", clean(serv[1]).lower())
    out["cal"] = round(float(cal[1]))
    for key, label, unit in NUTRIENTS:
        m = re.search(r"\b" + label + r"\s+([\d.]+)\s*" + unit + r"\b", text)
        if m:
            v = float(m[1])
            v = round(v) if unit == "mg" or v >= 10 else round(v, 1)
            out[key] = int(v) if v == int(v) else v
    al = re.search(r'class="labelallergensvalue">([^<]*)<', page)
    if al and clean(al[1]):
        out["allergens"] = [a.strip() for a in clean(al[1]).split(",") if a.strip()]
    return out


def update_nutrition(jobs: "list[tuple[str, dt.date, str]]", today: dt.date, ex: ThreadPoolExecutor) -> None:
    """Read each meal's long menu for its dishes' recipe numbers, fetch the labels
    not cached yet, and write data/nutrition.json: {dish name: label}."""
    try:
        cache = json.loads(NUTRITION.read_text()).get("dishes", {})
    except (OSError, ValueError):
        cache = {}

    def get(url: str) -> str:
        try:
            return fetch(url, tries=2)
        except RuntimeError as e:
            print(e, file=sys.stderr)
            return ""

    longs = list(ex.map(lambda j: get(long_url(*j)), jobs))
    recs: "dict[str, str]" = {}
    for page in longs:
        for dish, rec in parse_long(page):
            recs.setdefault(dish, rec)
    stamp = today.isoformat()
    want = sorted({rec for dish, rec in recs.items() if dish not in cache or cache[dish].get("rec") != rec})
    labels = dict(zip(want, ex.map(lambda r: parse_label(get(label_url(r))), want)))
    for dish, rec in recs.items():
        if rec in labels:
            if labels[rec]:
                cache[dish] = {"rec": rec, **labels[rec]}
            else:
                cache.pop(dish, None)
        if dish in cache:
            cache[dish]["seen"] = stamp
    cutoff = (today - dt.timedelta(days=NUTRITION_KEEP_DAYS)).isoformat()
    cache = {k: v for k, v in sorted(cache.items()) if v.get("seen", "") >= cutoff}
    NUTRITION.write_text(json.dumps({"generated": dt.datetime.now(TZ).isoformat(timespec="seconds"),
                                     "dishes": cache}, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"wrote {NUTRITION} ({len(cache)} dishes, {len(want)} labels fetched, "
          f"{sum(1 for p in longs if p)}/{len(longs)} long menus)")


def main() -> int:
    today = dt.datetime.now(TZ).date()
    monday = today - dt.timedelta(days=today.weekday())
    dates = [monday + dt.timedelta(days=i) for i in range(7 * (WEEKS_AHEAD + 1))]

    jobs = [(loc, d) for _, loc, _ in KITCHENS for d in dates]
    with ThreadPoolExecutor(max_workers=8) as ex:
        pages = list(ex.map(lambda j: fetch(menu_url(*j)), jobs))

        DATA.mkdir(parents=True, exist_ok=True)
        ok = True
        meals_to_read = []
        for k, (fid, loc, name) in enumerate(KITCHENS):
            mine = pages[k * len(dates):(k + 1) * len(dates)]
            path = DATA / f"{fid}.json"
            if not all(looks_ok(p) for p in mine):
                # FoodPro changed its pages (or answered with an error): keep the
                # last good file and fail the run, which opens an issue.
                print(f"{name}: unexpected FoodPro page; leaving {path.name} untouched", file=sys.stderr)
                ok = False
                continue
            out = build(loc, name, dates, mine, today)
            gone = break_start(dates, mine)
            if gone:
                # Between terms nothing is posted at all: keep the day the break
                # began from the last file, if it said.
                if gone == dates[0]:
                    try:
                        gone = dt.date.fromisoformat(json.loads(path.read_text()).get("breakFrom") or gone.isoformat())
                    except (OSError, ValueError):
                        pass
                try:
                    back = find_reopening(loc, dates[-1], ex)
                except RuntimeError as e:
                    print(e, file=sys.stderr)
                    back = None
                out["breakFrom"] = gone.isoformat()
                out["reopens"] = back.isoformat() if back else None
            path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False) + "\n")
            n_items = sum(len(c["items"]) for w in out["weeks"] for d in w["days"] for m in d["meals"] for c in m["categories"])
            print(f"wrote {path} ({len(out['weeks'])} weeks, {n_items} items"
                  + (f", break from {out['breakFrom']}, back {out['reopens']}" if gone else "") + ")")
            # the cafés' long menus only list breakfast; their dishes that the
            # halls also serve still find a label by name
            if loc not in CAFES:
                for d, page in zip(dates, mine):
                    for meal in dict.fromkeys(re.findall(r'mealName=([A-Za-z+]+)"', page)):
                        meals_to_read.append((loc, d, meal.replace("+", " ")))
        try:
            update_nutrition(meals_to_read, today, ex)
        except Exception as e:  # noqa: BLE001  (nutrition is extra: never fail the menus for it)
            print(f"nutrition: {e!r}", file=sys.stderr)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
