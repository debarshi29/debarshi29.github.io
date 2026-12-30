"""Update posts.json from the blogs and links in feeds.json. Standard library only.

feeds.json   "feeds": [{"source", "url"}]   RSS or Atom feeds
             add "page": true when the URL is a blog's own page, for a blog without a feed
             "links": ["https://..."] or [{"url", "source", "title"}]   single posts
posts.json   "posts": what Shuffle draws from
             "picks": the read of the day for each IST date, set a week ahead

A feed or link that fails keeps what was saved before.
"""
import json
import os
import sys
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
IST = timezone(timedelta(hours=5, minutes=30))
PER_FEED = 8        # newest posts kept from each blog
DAYS_AHEAD = 7      # picks set in advance, so a missed run does no harm
DAYS_KEPT = 60      # past picks kept, so posts do not repeat soon
MAX_BYTES = 30_000_000  # some feeds carry every post in full


def warn(text):
    print(f"::warning::{text}" if os.environ.get("GITHUB_ACTIONS") else f"warning: {text}")


def get(url):
    request = Request(url, headers={
        "User-Agent": "Mozilla/5.0 (compatible; reading-list/1.0)",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",  # Uber answers 406 without it
    })
    with urlopen(request, timeout=25) as response:
        body = response.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise ValueError("response too large")
        return body, response.headers.get_content_charset() or "utf-8"


def web_url(url, base=""):
    """An absolute https URL, or an empty string."""
    url = urljoin(base, (url or "").strip())
    parts = urlsplit(url)
    return url if parts.scheme == "https" and parts.netloc else ""


def clean(text):
    return " ".join(unescape(text or "").split())


def day(text):
    text = (text or "").strip()
    for parse in (
        parsedate_to_datetime,
        lambda t: datetime.fromisoformat(t.replace("Z", "+00:00")),
        lambda t: datetime.strptime(t, "%B %d, %Y"),
    ):
        try:
            return parse(text).date().isoformat()
        except (ValueError, TypeError):
            pass
    return ""


def read_feed(feed):
    body, _ = get(feed["url"])
    posts = []
    for item in ET.fromstring(body.strip()).iter():
        if item.tag.rpartition("}")[2] not in ("item", "entry"):
            continue
        found = {}
        for child in item:
            name = child.tag.rpartition("}")[2]
            if name == "link" and child.get("href"):  # Atom
                if child.get("rel", "alternate") == "alternate":
                    found.setdefault("link", child.get("href"))
            else:
                found.setdefault(name, child.text)
        url, title = web_url(found.get("link"), feed["url"]), clean(found.get("title"))
        if url and title:
            when = day(found.get("pubDate") or found.get("published") or found.get("updated"))
            posts.append({"title": title, "source": feed["source"], "url": url, "image": None, "date": when})
    if not posts:
        raise ValueError("no posts found")
    return posts


class Cards(HTMLParser):
    """Posts on a blog's own page: a link whose text is the title, directly followed by a date."""

    def __init__(self):
        super().__init__()
        self.found, self.href, self.link, self.text = [], None, None, ""

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.href, self.text = dict(attrs).get("href"), ""

    def handle_endtag(self, tag):
        if tag == "a":
            if self.href and clean(self.text):
                self.link = (self.href, clean(self.text))
            self.href = None

    def handle_data(self, data):
        if self.href:
            self.text += data
        elif self.link and data.strip():
            if day(data):
                self.found.append((*self.link, day(data)))
            self.link = None


def read_blog_page(feed):
    body, charset = get(feed["url"])
    cards = Cards()
    cards.feed(body.decode(charset, "replace"))
    posts = {}
    for href, title, when in cards.found:
        url = web_url(href, feed["url"])
        if url:
            posts.setdefault(url, {"title": title, "source": feed["source"], "url": url, "image": None, "date": when})
    if not posts:
        raise ValueError("no posts found; the page may have changed")
    return list(posts.values())


class Meta(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.title, self.in_title = {}, "", False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta":
            name = attrs.get("property") or attrs.get("name")
            if name and attrs.get("content"):
                self.tags.setdefault(name.lower(), attrs["content"])
        self.in_title = tag == "title" and not self.title

    def handle_endtag(self, tag):
        self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data


def read_page(url):
    body, charset = get(url)
    meta = Meta()
    meta.feed(body.decode(charset, "replace"))
    return meta


def add_image(post):
    """image: a URL, "" when the page has none, None when it could not be read (tried again next run)."""
    if post["image"] is None:
        try:
            tags = read_page(post["url"]).tags
            post["image"] = web_url(tags.get("og:image") or tags.get("og:image:url"), post["url"])
        except Exception as error:
            warn(f"no image for {post['url']}: {error}")
    return post


def read_link(link):
    link = {"url": link} if isinstance(link, str) else link
    url = web_url(link["url"])
    if not url:
        raise ValueError("not an https link")
    page = read_page(url)
    title = link.get("title") or clean(page.tags.get("og:title") or page.title)
    if not title:
        raise ValueError("no title found")
    source = link.get("source") or clean(page.tags.get("og:site_name")) or urlsplit(url).netloc.removeprefix("www.")
    image = web_url(page.tags.get("og:image"), url)
    return {"title": title, "source": source, "url": url, "image": image, "date": "", "manual": True}


def attempt(function, value):
    try:
        return function(value)
    except Exception as error:
        warn(f"kept earlier data for {value['url'] if isinstance(value, dict) else value}: {error}")
        return None


def plan(posts, old_picks, old_posts, today):
    """Choose a post per day. Today never changes; a later day changes only if its post's blog was removed."""
    sources = {p["source"] for p in posts}
    known = {p["url"]: p for p in [*old_posts, *posts]}
    picks = {
        d: url for d, url in old_picks.items()
        if (today - date.fromisoformat(d)).days <= DAYS_KEPT
        and (d <= today.isoformat() or (url in known and known[url]["source"] in sources))
    }
    for ahead in range(DAYS_AHEAD + 1):
        d = (today + timedelta(days=ahead)).isoformat()
        if d in picks or not posts:
            continue
        last_url, last_source = {}, {}
        for when, url in sorted(picks.items()):
            last_url[url] = when
            if url in known:
                last_source[known[url]["source"]] = when
        # Least recently shown post first, then the blog that has waited longest, then feed order.
        picks[d] = min(posts, key=lambda p: (last_url.get(p["url"], ""), last_source.get(p["source"], "")))["url"]
    return dict(sorted(picks.items()))


def main():
    config = json.loads((ROOT / "feeds.json").read_text(encoding="utf-8"))
    target = ROOT / "posts.json"
    old = json.loads(target.read_text(encoding="utf-8")) if target.exists() else {"posts": [], "picks": {}}
    saved = {p["url"]: p for p in old["posts"]}
    today = datetime.now(IST).date()

    with ThreadPoolExecutor(8) as pool:
        feeds = list(pool.map(lambda f: attempt(read_blog_page if f.get("page") else read_feed, f), config["feeds"]))
        links = list(pool.map(lambda l: attempt(read_link, l), config["links"]))

        posts = {}
        for link, result in zip(config["links"], links):
            result = result or saved.get(link if isinstance(link, str) else link["url"])
            if result:
                posts[result["url"]] = result
        for feed, result in zip(config["feeds"], feeds):
            # Saved posts fill the gaps: some feeds fail, or return only part of their list.
            fresh = {p["url"]: p for p in result or []}
            earlier = [p for p in old["posts"]
                       if p["source"] == feed["source"] and not p.get("manual") and p["url"] not in fresh]
            newest = sorted([*fresh.values(), *earlier], key=lambda p: p["date"], reverse=True)  # undated: feed order
            for post in newest[:PER_FEED]:
                if post["url"] in saved:
                    post["image"] = saved[post["url"]]["image"]
                posts.setdefault(post["url"], post)
        posts = list(pool.map(add_image, posts.values()))

    picks = plan(posts, old["picks"], old["posts"], today)
    # A post that has left its feed stays while a day still points to it.
    current = {p["url"] for p in posts}
    needed = {url for d, url in picks.items() if d >= (today - timedelta(days=1)).isoformat()}
    posts += [saved[url] for url in sorted(needed - current) if url in saved]

    text = json.dumps({"posts": posts, "picks": picks}, ensure_ascii=False, indent=1) + "\n"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(text, encoding="utf-8", newline="\n")
    temporary.replace(target)
    print(f"{len(posts)} posts; {sum(r is not None for r in feeds)} of {len(feeds)} feeds and "
          f"{sum(r is not None for r in links)} of {len(links)} links read; today: {picks.get(today.isoformat())}")


if __name__ == "__main__":
    sys.exit(main())
