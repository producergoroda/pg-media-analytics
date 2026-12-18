"""Read MAX channel statistics. Python 3.10+, no third-party packages."""
import argparse
from datetime import date, datetime, time, timedelta, timezone
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from time import sleep
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPRedirectHandler, Request
from zoneinfo import ZoneInfo

HOST = "https://platform-api2.max.ru"
MSK = ZoneInfo("Europe/Moscow")


class Failure(Exception):
    """Only application-defined, redacted errors may reach stderr."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def client(token):
    if not token or not token.isascii() or not token.isprintable() or " " in token:
        raise Failure("Нужен секрет MAX_BOT_TOKEN.")
    opener = build_opener(NoRedirect)

    def get(path, **params):
        url = HOST + path + ("?" + urlencode(params) if params else "")
        req = Request(url, headers={"Authorization": token})
        for i in range(3):
            try:
                sleep(0.1)
                with opener.open(req, timeout=25) as response:
                    return json.load(response)
            except HTTPError as err:
                err.close()
                if err.code not in (429, 500, 502, 503, 504) or i == 2:
                    raise Failure(f"MAX HTTP {err.code}") from None
                sleep(2 ** i)
            except (OSError, ValueError):
                raise Failure("Ошибка сети, TLS или формата ответа MAX.") from None
    return get


def discover(get):
    # No marker and no acknowledgment of updates. Dedicated bot only.
    response = get("/updates", types="bot_added", timeout=5, limit=1)
    for event in response["updates"]:
        if event.get("update_type") == "bot_added" and type(event.get("chat_id")) is int:
            cid = event["chat_id"]
            chat = get(f"/chats/{cid}")
            if chat["type"] == "channel" and chat["chat_id"] == cid:
                return cid
    raise Failure("Свежего события bot_added для канала нет.")


def count(n):
    if n is not None and (type(n) is not int or n < 0):
        raise Failure("Некорректный счётчик MAX.")
    return n


def collect(get, cid, title, start, end):
    if not title or not -2**63 <= cid < 2**63 or cid == 0:
        raise Failure("Проверьте MAX_CHANNEL_TITLE и MAX_CHAT_ID.")
    if end < start:
        raise Failure("Неверный диапазон.")
    lo = int(datetime.combine(start, time.min, MSK).timestamp())
    hi = int(datetime.combine(end + timedelta(days=1), time.min, MSK).timestamp())
    chat = get(f"/chats/{cid}")
    if (chat["chat_id"] != cid or chat["type"] != "channel" or
            chat["status"] != "active" or chat.get("title") != title):
        raise Failure("ID, тип, статус или название канала MAX не совпали.")
    cursor = hi * 1000
    posts = {}
    while True:
        # MAX uses 'from' as the upper bound. Overlap the last millisecond.
        batch = get("/messages", **{"chat_id": cid, "from": cursor, "count": 100})["messages"]
        if not isinstance(batch, list) or len(batch) > 100:
            raise Failure("Некорректная страница MAX.")
        if not batch:
            break
        oldest = cursor
        for msg in batch:
            recipient = msg["recipient"]
            ts = msg["timestamp"]
            if (recipient["chat_id"] != cid or recipient["chat_type"] != "channel"
                    or type(ts) is not int or ts < 10**12 or ts > cursor):
                raise Failure("Некорректный источник или время сообщения.")
            oldest = min(ts, oldest)
            if not lo * 1000 <= ts < hi * 1000:
                continue
            mid = msg["body"]["mid"]
            if not isinstance(mid, str) or not mid or len(mid) > 256:
                raise Failure("Неверный ID поста.")
            url = msg.get("url") or ""
            public = chat.get("is_public") is True and re.fullmatch(
                r"https://max\.ru/(?!join/)[\w-]+/[\w-]+", url, re.ASCII)
            posts[mid] = {"post_id": mid, "date": ts // 1000,
                          "views": count((msg.get("stat") or {}).get("views")),
                          "url": url if public else None}
        if len(batch) < 100 or oldest < lo * 1000:
            break
        if oldest + 1 >= cursor:
            raise Failure("Пагинация остановилась. Полнота не подтверждена.")
        cursor = oldest + 1
    return {"platform": "max", "channel_id": str(cid),
            "participants_count": count(chat.get("participants_count")),
            "collected_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "from": lo, "until_exclusive": hi,
            "posts": sorted(posts.values(), key=lambda p: (p["date"], p["post_id"]))}


def save(path, data):
    dest = path.resolve()
    if Path(__file__).resolve().parents[2] in dest.parents or path.is_symlink():
        raise Failure("Экспортируйте вне репозитория в отдельный файл.")
    with tempfile.NamedTemporaryFile(mode="w", dir=dest.parent, delete=False) as f:
        try:
            json.dump(data, f, allow_nan=False)
            f.close()
            os.replace(f.name, dest)
        finally:
            Path(f.name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--discover", action="store_true")
    parser.add_argument("--start", type=date.fromisoformat, default="2026-09-01")
    parser.add_argument("--end", type=date.fromisoformat, default="2026-11-30")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    get = client(os.environ.get("MAX_BOT_TOKEN"))
    if args.discover:
        print(discover(get))
        return
    if not args.output or not os.environ.get("MAX_CHAT_ID"):
        raise Failure("Нужны --output и MAX_CHAT_ID.")
    result = collect(get, int(os.environ["MAX_CHAT_ID"]), os.environ.get("MAX_CHANNEL_TITLE"),
                     args.start, args.end)
    save(args.output, result)


if __name__ == "__main__":
    try:
        main()
    except Failure as err:
        sys.exit(str(err))
    except Exception:
        sys.exit("MAX: проверьте параметры, формат ответа и путь экспорта.")
