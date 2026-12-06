"""ASCENT news robot.

Runs every hour (GitHub Actions):
1. reads the RSS feeds listed in automation/sources.json
2. Claude sorts each new story: red (urgent), yellow, grey, or skip
3. red is published at once, the best yellow every 2 days, the best grey every 7 days
4. for each story to publish, Claude reads the original and writes a short summary in its own words
5. writes news/<slug>.html and news/news-data.js, which the site reads

Needs the ANTHROPIC_API_KEY secret. Only uses the standard library + the anthropic SDK.
"""
import datetime as dt
import email.utils
import html
import json
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

import anthropic

ROOT = Path(__file__).resolve().parent.parent
AUTO = ROOT / "automation"
NEWS = ROOT / "news"
STATE = Path(os.environ.get("STATE_DIR") or ROOT / "bot-state")  # robot memory, kept on a separate branch
SEEN_FILE = STATE / "seen.json"
QUEUE_FILE = STATE / "queue.json"
STATE_FILE = STATE / "state.json"
DATA_FILE = NEWS / "news-data.json"
JS_FILE = NEWS / "news-data.js"
COVERS = ["images/news.jpg"]  # add more images (public-domain paintings) here to rotate covers

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 AscentNews/1.0"
NOW = dt.datetime.now(dt.timezone.utc)


def load_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def fetch(url, limit=2_000_000):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read(limit)


def strip_tags(text):
    text = re.sub(r"(?is)<(script|style|noscript|svg|nav|footer|header|form|aside)[^>]*>.*?</\1>", " ", text or "")
    text = re.sub(r"(?s)<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def parse_date(value):
    if not value:
        return None
    try:
        d = email.utils.parsedate_to_datetime(value)
    except (TypeError, ValueError):
        try:
            d = dt.datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)


def read_feed(feed):
    root = ET.fromstring(fetch(feed["url"]))
    items = []
    for el in root.iter():
        tag = el.tag.split("}")[-1]
        if tag not in ("item", "entry"):
            continue
        get = lambda name: next((c for c in el if c.tag.split("}")[-1] == name), None)
        title = get("title")
        link = get("link")
        url = (link.get("href") if link is not None and link.get("href") else (link.text if link is not None else "")) or ""
        first = lambda *names: next((e for e in map(get, names) if e is not None), None)
        summary = first("description", "summary", "content")
        date = first("pubDate", "published", "updated", "date")
        image = ""
        for c in el:
            t = c.tag.split("}")[-1]
            if t in ("content", "thumbnail", "enclosure") and (c.get("url") or "").startswith("http") \
                    and (c.get("medium") == "image" or "image" in (c.get("type") or "") or t == "thumbnail"
                         or re.search(r"\.(jpe?g|png|webp)(\?|$)", c.get("url"), re.I)):
                image = c.get("url")
                break
        items.append({
            "source": feed["name"],
            "region": feed.get("region", ""),
            "title": strip_tags(title.text if title is not None else ""),
            "url": url.strip(),
            "summary": strip_tags(summary.text if summary is not None else "")[:500],
            "date": parse_date(date.text if date is not None else None),
            "image": image,
        })
    return items


def collect_candidates(feeds, seen):
    out = []
    for feed in feeds:
        try:
            items = read_feed(feed)
            print(f"[feed] {feed['name']}: {len(items)} items")
        except Exception as e:  # one broken feed must not stop the robot
            print(f"[feed] {feed['name']}: FAILED ({e})")
            continue
        for it in items:
            if not it["url"] or not it["title"] or it["url"] in seen:
                continue
            if it["date"] and (NOW - it["date"]).days > 3:
                continue
            out.append(it)
    return out[:120]


def ask_json(client, model, prompt, schema, max_tokens=8000):
    extra = {} if "haiku" in model else {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}
    resp = client.beta.messages.create(
        model=model,
        max_tokens=max_tokens,
        **extra,
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": schema}},
        messages=[{"role": "user", "content": prompt}],
    )
    if resp.stop_reason == "refusal":
        raise RuntimeError("model declined this request")
    text = next(b.text for b in resp.content if b.type == "text")
    return json.loads(text)


TRIAGE_SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "n": {"type": "integer"},
                    "tier": {"type": "string", "enum": ["red", "yellow", "grey", "skip"]},
                    "score": {"type": "integer"},
                },
                "required": ["n", "tier", "score"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["items"],
    "additionalProperties": False,
}

WRITE_SCHEMA = {
    "type": "object",
    "properties": {
        "skip": {"type": "boolean"},
        "title": {"type": "string"},
        "dek": {"type": "string"},
        "paragraphs": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["skip", "title", "dek", "paragraphs"],
    "additionalProperties": False,
}


def triage(client, settings, candidates):
    """Sort every new story into red / yellow / grey / skip, with a score 1-10."""
    lines = [f"[{i}] ({c['source']}, {c['date']:%d %b %Y}) {c['title']} — {c['summary'][:300]}" if c["date"] else
             f"[{i}] ({c['source']}) {c['title']} — {c['summary'][:300]}" for i, c in enumerate(candidates)]
    prompt = (
        "You are the news editor of 'Ascent', a personal publication about law. "
        f"Readers: {settings['audience']}. Scope: {settings['focus']}.\n\n"
        f"Today is {NOW:%d %B %Y}. Sort EVERY candidate story below into one tier:\n"
        "- red: urgent and major. A landmark ruling of a supreme/constitutional court or of the ECHR or EU Court, "
        "a major law adopted or entering into force, or a legal event of wide international significance happening now. "
        "Red must be rare: on a normal day zero or one story.\n"
        "- yellow: notable legal news worth a story within a couple of days (important rulings, new regulations, "
        "significant cases, developments in legal practice).\n"
        "- grey: ordinary but interesting legal news, fine for a weekly pick (curious cases, legal trends, smaller reforms).\n"
        "- skip: not really about law, pure politics or crime gossip, opinion/ads, or a duplicate of another candidate.\n"
        "Also give each a score from 1 (weak) to 10 (excellent) for how interesting it is to the readers.\n\n"
        + "\n".join(lines)
    )
    out = ask_json(client, settings.get("triage_model", settings["model"]), prompt, TRIAGE_SCHEMA, max_tokens=8000)
    return {x["n"]: x for x in out["items"] if 0 <= x["n"] < len(candidates)}


def find_image(raw_html):
    """The picture the publisher itself chose for sharing this article (og:image / twitter:image)."""
    for prop in ("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"):
        for pattern in (rf'<meta[^>]+(?:property|name)=["\']{prop}["\'][^>]*content=["\']([^"\']+)',
                        rf'<meta[^>]+content=["\']([^"\']+)["\'][^>]*(?:property|name)=["\']{prop}["\']'):
            m = re.search(pattern, raw_html, re.I)
            if m:
                url = html.unescape(m.group(1)).strip()
                if url.startswith("//"):
                    url = "https:" + url
                if url.startswith("https://") and not re.search(r"logo|placeholder|default", url, re.I):
                    return url
    return ""


def write_story(client, settings, cand):
    try:
        raw = fetch(cand["url"]).decode("utf-8", "ignore")
        page = strip_tags(raw)
        cand["image"] = find_image(raw) or cand.get("image", "")
    except Exception as e:
        print(f"[fetch] could not open article ({e}); using the feed summary only")
        page = ""
    source_text = (cand["summary"] + "\n\n" + page)[:20000]
    prompt = (
        "Write a short news piece for 'Ascent', a calm, thoughtful personal law publication. Rules:\n"
        "- English. 180–320 words in 3–5 paragraphs. Plain, elegant, neutral; no hype, no emojis, no clickbait.\n"
        "- Use only facts stated in the source below. Never invent names, dates, numbers or quotes.\n"
        "- Write entirely in your own words. Do not copy sentences or distinctive phrases from the source; no direct quotes.\n"
        "- First paragraph: what happened. Then: the legal question or rule involved, and why it matters for "
        "lawyers or students. If useful, one short sentence on what happens next.\n"
        "- title: max 90 characters, sentence case. dek: one sentence summary, max 160 characters.\n"
        "- Set skip=true (and leave other fields short) if the source is not really a legal story, is an ad, "
        "or has too little information.\n\n"
        f"Source: {cand['source']}\nOriginal headline: {cand['title']}\nURL: {cand['url']}\n\nSOURCE TEXT:\n{source_text}"
    )
    return ask_json(client, settings["model"], prompt, WRITE_SCHEMA)


def slugify(text):
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:70].rstrip("-") or "news"


def date_label(d):
    return f"{d.day} {d.strftime('%B %Y')}"


def render_page(item, all_items):
    tpl = (AUTO / "template.html").read_text(encoding="utf-8")
    esc = lambda s: html.escape(s, quote=True)
    body = "\n".join(f"      <p>{esc(p)}</p>" for p in item["paragraphs"])
    more = [x for x in all_items if x["id"] != item["id"]][:3]
    more_html = "\n".join(
        f'          <a href="{x["id"]}.html"><span class="news-more__title">{esc(x["title"])}</span>'
        f'<span class="news-more__date">{esc(x["date_label"])}</span></a>' for x in more
    ) or '          <a href="../index.html#interesting-news"><span class="news-more__title">All news</span><span class="news-more__date"></span></a>'
    out = (tpl.replace("{{TITLE}}", esc(item["title"]))
              .replace("{{DEK}}", esc(item["dek"]))
              .replace("{{KICKER}}", "Breaking" if item.get("tier") == "red" else "Interesting News")
              .replace("{{DATE_LABEL}}", esc(item["date_label"]))
              .replace("{{COVER}}", esc(item.get("image") or "../" + item["cover"]))
              .replace("{{SOURCE_LABEL}}", "Source and photo" if item.get("image") else "Source")
              .replace("{{SOURCE}}", esc(item["source"]))
              .replace("{{SOURCE_URL}}", esc(item["source_url"]))
              .replace("{{BODY}}", body)
              .replace("{{MORE}}", more_html))
    (NEWS / f"{item['id']}.html").write_text(out, encoding="utf-8")


def save_site(items):
    DATA_FILE.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    public = [{k: x.get(k, "") for k in ("id", "title", "dek", "date_label", "source", "cover", "image", "tier")} for x in items]
    JS_FILE.write_text("/* Generated automatically by automation/update_news.py — do not edit by hand */\n"
                       "window.ASCENT_NEWS = " + json.dumps(public, ensure_ascii=False, indent=2) + ";\n", encoding="utf-8")
    for x in items:  # refresh "More news" on every page
        render_page(x, items)


def make_item(story, cand, tier, n_items):
    return {
        "id": f"{NOW:%Y-%m-%d}-{slugify(story['title'])}",
        "title": story["title"].strip(),
        "dek": story["dek"].strip(),
        "paragraphs": [p.strip() for p in story["paragraphs"] if p.strip()],
        "date": NOW.isoformat(),
        "date_label": date_label(NOW),
        "source": cand["source"],
        "source_url": cand["url"],
        "tier": tier,
        "image": cand.get("image", "") if (cand.get("image", "").startswith("https://")) else "",
        "image_checked": True,
        "cover": COVERS[n_items % len(COVERS)],
    }


def is_due(state, tier, days):
    last = state.get("last", {}).get(tier)
    return not last or (NOW - dt.datetime.fromisoformat(last)).total_seconds() >= days * 86400 - 3600


def main():
    settings = load_json(AUTO / "settings.json", {})
    feeds = load_json(AUTO / "sources.json", {})["feeds"]
    STATE.mkdir(parents=True, exist_ok=True)
    seen = set(load_json(SEEN_FILE, []))
    queue = load_json(QUEUE_FILE, [])
    state = load_json(STATE_FILE, {"last": {}})
    items = load_json(DATA_FILE, [])
    tiers = settings.get("tiers", {"yellow_every_days": 2, "grey_every_days": 7, "max_red_per_run": 2})

    # 1. new stories -> sorted into tiers -> waiting queue
    candidates = collect_candidates(feeds, seen)
    print(f"[candidates] {len(candidates)} new stories")
    client = None
    if candidates:
        client = anthropic.Anthropic()
        verdicts = triage(client, settings, candidates)
        for i, c in enumerate(candidates):
            seen.add(c["url"])
            v = verdicts.get(i)
            if not v or v["tier"] == "skip":
                continue
            queue.append({**c, "date": c["date"].isoformat() if c["date"] else None,
                          "tier": v["tier"], "score": v["score"], "found": NOW.isoformat()})
            print(f"[{v['tier']:6}] {v['score']:>2}  {c['title']}")

    # forget waiting stories older than 8 days (red ones expire after 1 day: they are no longer urgent)
    def fresh(q):
        age = (NOW - dt.datetime.fromisoformat(q["found"])).total_seconds() / 86400
        return age < (1 if q["tier"] == "red" else 8)
    queue = [q for q in queue if fresh(q)]

    # 2. decide what to publish now
    by_best = lambda tier: sorted([q for q in queue if q["tier"] == tier], key=lambda q: -q["score"])
    plan = [("red", q) for q in by_best("red")[: int(tiers.get("max_red_per_run", 2))]]
    if is_due(state, "yellow", tiers.get("yellow_every_days", 2)):
        plan += [("yellow", q) for q in by_best("yellow")[:3]]  # spares, only one is published
    if is_due(state, "grey", tiers.get("grey_every_days", 7)):
        plan += [("grey", q) for q in by_best("grey")[:3]]

    new_items = []
    published = {"red": 0, "yellow": 0, "grey": 0}
    limits = {"red": int(tiers.get("max_red_per_run", 2)), "yellow": 1, "grey": 1}
    for tier, cand in plan:
        if published[tier] >= limits[tier]:
            continue
        queue = [q for q in queue if q["url"] != cand["url"]]
        client = client or anthropic.Anthropic()
        try:
            story = write_story(client, settings, cand)
        except Exception as e:
            print(f"[error] {cand['title']}: {e}")
            continue
        if story["skip"] or not story["paragraphs"]:
            print(f"[skip] {cand['title']}")
            continue
        item = make_item(story, cand, tier, len(items) + len(new_items))
        if any(x["id"] == item["id"] for x in items + new_items):
            item["id"] += f"-{len(items) + len(new_items)}"
        new_items.append(item)  # red first, then yellow, then grey
        published[tier] += 1
        state.setdefault("last", {})[tier] = NOW.isoformat()
        print(f"[published:{tier}] {item['title']}  <- {cand['source']}")

    items = new_items + items

    # older news without a photo: try once to take the publisher's picture
    backfilled = 0
    for x in items:
        if x.get("image_checked"):
            continue
        x["image_checked"] = True
        backfilled += 1
        try:
            x["image"] = find_image(fetch(x["source_url"]).decode("utf-8", "ignore"))
        except Exception as e:
            print(f"[image] {x['id']}: {e}")

    # 3. save
    SEEN_FILE.write_text(json.dumps(sorted(seen)[-5000:], indent=0), encoding="utf-8")
    QUEUE_FILE.write_text(json.dumps(queue, ensure_ascii=False, indent=1), encoding="utf-8")
    STATE_FILE.write_text(json.dumps(state, indent=1), encoding="utf-8")
    if sum(published.values()) or backfilled:
        max_items = int(settings.get("max_news_on_site", 60))
        for old in items[max_items:]:
            (NEWS / f"{old['id']}.html").unlink(missing_ok=True)
        save_site(items[:max_items])
    print(f"Done: published {published}, waiting in queue: {len(queue)}.")


if __name__ == "__main__":
    sys.exit(main())
