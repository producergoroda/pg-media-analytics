"""Public Telegram preview, no cookies, no message bodies, fixed channel."""
import re
from html.parser import HTMLParser
from urllib.request import build_opener, HTTPRedirectHandler, Request

CHANNEL = "producer_goroda"
BASE = "https://t.me/s/" + CHANNEL


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Preview(HTMLParser):
    def __init__(self):
        super().__init__()
        self.title = None
        self.rows = {}
        self.row = None
        self.views = False
        self.date = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        classes = a.get("class", "").split()
        if tag == "meta" and a.get("property") == "og:title":
            self.title = a.get("content")
        if "data-post" in a:
            match = re.fullmatch(CHANNEL + r"/([1-9][0-9]*)", a["data-post"])
            if not match:
                raise ValueError("Unexpected channel")
            key = int(match[1])
            self.row = dict(post_id=key, url="https://t.me/"+a["data-post"], views_display=None)
            self.rows[key] = self.row
        if self.row is None:
            return
        if tag == "span" and "tgme_widget_message_views" in classes:
            self.views = True
        if tag == "a":
            self.date = "tgme_widget_message_date" in classes and a.get("href") == self.row["url"]
        if tag == "time" and self.date and re.fullmatch(r"[0-9:T+Z.-]{10,40}", a.get("datetime","")):
            self.row["published_at"] = a["datetime"]

    def handle_data(self, data):
        if self.views and self.row and re.fullmatch(r"[0-9., ]{1,20}[KMB]?",data.strip()):
            self.row["views_display"] = data.strip()

    def handle_endtag(self, tag):
        if tag == "span":
            self.views = False
        if tag == "a":
            self.date = False


def public_page(before=0):
    if not 0 <= before <= 2**31-1:
        raise ValueError("Invalid cursor")
    url = BASE + ("?before="+str(before) if before else "")
    opener = build_opener(NoRedirect)
    with opener.open(Request(url, headers={"User-Agent":"PG-Media-Analytics/1.0"}),timeout=15) as response:
        raw = response.read(4_000_001)
    if len(raw)>4_000_000:
        raise ValueError("Unexpected response size")
    page=Preview()
    page.feed(raw.decode("utf8"))
    if page.title!="Продюсер города" or not page.rows:
        raise ValueError("Telegram channel identity not confirmed")
    return page
