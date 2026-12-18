"""Anonymous MAX connectivity check. Never follow redirects or invitation links."""
import json
import re
import sys
import urllib.request
from datetime import datetime
from html.parser import HTMLParser


class DirectOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Metadata(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active = False
        self.items = []

    def handle_starttag(self, tag, attrs):
        self.active = tag == "script" and dict(attrs).get("type") == "application/ld+json"

    def handle_endtag(self, tag):
        self.active = False

    def handle_data(self, data):
        if self.active:
            item = json.loads(data)
            if isinstance(item, dict):
                self.items.append(item)


def read(url):
    with urllib.request.build_opener(DirectOnly).open(url, timeout=15) as result:
        parser = Metadata()
        parser.feed(result.read(3_000_000).decode())
        return parser.items


def check(slug, title, fetch=read):
    if not re.fullmatch('[a-zA-Z0-9_]{3,64}', slug) or slug.lower() == 'join' or not title.strip():
        raise ValueError()
    base = 'https://max.ru/' + slug
    items = fetch(base)
    channel = next(i for i in items if i.get('@type') == 'Organization'
                   and i.get('url') == base and i.get('name') == title)
    counter = channel.get('interactionStatistic', {})
    followers = (counter.get('interactionType') == 'https://schema.org/FollowAction'
                 and type(counter.get('userInteractionCount')) is int
                 and counter['userInteractionCount'] >= 0)
    urls = {entry['url'] for i in items if i.get('@type') == 'ItemList'
            for entry in i.get('itemListElement', [])
            if re.fullmatch(re.escape(base) + '/[A-Za-z0-9_-]+', entry.get('url', ''))}
    print('MAX public identity verified, follower field:', followers, 'recent links:', len(urls), flush=True)
    if not urls:
        return False
    url = sorted(urls)[0]
    post = next(i for i in fetch(url) if i.get('@type') == 'SocialMediaPosting' and i.get('url') == url)
    dated = datetime.fromisoformat(post['datePublished']).tzinfo is not None
    print('MAX public dated post:', dated, 'post interaction metadata:', bool(post.get('interactionStatistic')))
    return followers and dated


if __name__ == '__main__':
    try:
        ok = check(*sys.argv[1:])
    except Exception as exc:
        sys.exit('MAX public check failed: ' + type(exc).__name__)
    sys.exit(0 if ok else 1)
