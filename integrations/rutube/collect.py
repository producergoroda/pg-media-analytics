"""Public RUTUBE channel feed. Python 3.10+, no authentication or dependencies."""
import argparse
import json
import os
import re
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

MSK = timezone(timedelta(hours=3))
CHANNEL_ID = 73028462
API = "https://rutube.ru/api/video/person/"


def channel_number(value):
    match = re.fullmatch(r"(?:https://rutube\.ru/channel/)?([1-9][0-9]{0,15})(?:/(?:videos/?)?)?", value)
    if not match:
        raise ValueError("Ожидается числовой ID канала или https://rutube.ru/channel/ID/")
    return int(match[1])


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(url):
    request = Request(url, headers={"Accept": "application/json", "User-Agent": "PG-Media-Analytics/1.0"})
    with build_opener(NoRedirect).open(request, timeout=20) as response:
        raw = response.read(8_000_001)
        if len(raw) > 8_000_000:
            raise ValueError("Слишком большой ответ")
        return json.loads(raw)


def count(raw):
    if type(raw) is int and raw >= 0:
        return raw
    if isinstance(raw, str) and re.fullmatch("[0-9]{1,18}", raw):
        return int(raw)
    return None


def check_channel(get=fetch):
    """Verify a live public feed without writing any videos or metrics."""
    data = get(f"{API}{CHANNEL_ID}/?page=1&format=json&origin__type=")
    items = data.get("results") if isinstance(data, dict) else None
    if not isinstance(items, list) or not items:
        raise ValueError("Channel identity not confirmed")
    for item in items:
        author = item.get("author") if isinstance(item, dict) else None
        if not isinstance(author, dict) or count(author.get("id")) != CHANNEL_ID:
            raise ValueError("Channel mismatch")
    return CHANNEL_ID


def timestamp(video):
    for key in ("publication_ts", "published_at", "created_ts"):
        if not video.get(key):
            continue
        dt = datetime.fromisoformat(str(video[key]).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            raise ValueError("Нет часового пояса")
        return dt.astimezone(MSK), key
    raise ValueError("Нет даты")


def collect(channel, start, end, get=fetch, pause=time.sleep):
    channel = channel_number(str(channel))
    if channel != CHANNEL_ID:
        raise ValueError("ID канала не совпал")
    if end < start:
        raise ValueError("Проверьте границы периода")
    rows = {}
    seen = set()
    duplicates = 0
    for page in range(1, 1001):
        if page > 1:
            pause(0.6)
        payload = get(f"{API}{channel}/?page={page}&format=json&origin__type=")
        if not isinstance(payload, dict) or not isinstance(payload.get("results"), list):
            raise ValueError("Неверная структура ленты")
        items = payload["results"]
        before = len(seen)
        for video in items:
            if not isinstance(video, dict) or not re.fullmatch("[a-f0-9]{32}", str(video.get("id"))):
                raise ValueError("Неизвестный формат ID видео")
            author = video.get("author")
            if not isinstance(author, dict) or count(author.get("id")) != channel:
                raise ValueError("Не подтверждён владелец видео")
            identifier = video["id"]
            if identifier in seen:
                duplicates += 1
                continue
            seen.add(identifier)
            when, field = timestamp(video)
            if start <= when.date() <= end:
                rows[identifier] = {
                    "id": identifier, "url": f"https://rutube.ru/video/{identifier}/",
                    "published_at": when.isoformat(), "date_source": field,
                    "views": count(video.get("hits")), "comments": count(video.get("comments_count")),
                    "duration_seconds": count(video.get("duration")),
                }
        # Reconstruct each next page on the fixed host. Do not follow response URLs.
        more = payload.get("has_next")
        if more is None and "next" in payload:
            more = bool(payload["next"])
        if type(more) is not bool or ("next" in payload and bool(payload["next"]) != more):
            raise ValueError("Не подтверждена пагинация")
        if (items or more) and before == len(seen):
            raise ValueError("Пустая или повторная страница")
        if not more:
            break
    else:
        raise ValueError("Достигнут предел страниц")
    videos = sorted(rows.values(), key=lambda row: row["published_at"])
    return {
        "platform": "rutube", "channel_id": channel, "from": start.isoformat(), "to": end.isoformat(),
        "timezone": "Europe/Moscow", "collected_at": datetime.now(timezone.utc).isoformat(),
        "videos": videos,
        "checks": {"pages": page, "scanned": len(seen), "duplicates": duplicates,
                   "owner_verified": bool(seen),
                   "created_date_fallbacks": sum(r["date_source"] == "created_ts" for r in videos),
                   "missing_views": sum(r["views"] is None for r in videos)}
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--channel", type=channel_number, default=CHANNEL_ID, choices=[CHANNEL_ID])
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--from", type=date.fromisoformat, dest="start", default="2026-09-01")
    parser.add_argument("--to", type=date.fromisoformat, dest="end", default="2026-11-30")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.check == bool(args.output):
        parser.error("Укажите либо --check, либо --output")
    if args.output and Path(__file__).resolve().parents[2] in args.output.resolve().parents:
        parser.error("Сохраняйте выгрузки вне репозитория")
    try:
        if args.check:
            print("RUTUBE channel verified:", check_channel())
            return 0
        report = collect(args.channel, args.start, args.end)
        report["checks"]["channel_source"] = "confirmed_id"
        content = json.dumps(report, ensure_ascii=False, indent=2)
        fd = os.open(args.output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            file.write(content + "\n")
        return 0
    except HTTPError as exc:
        print(f"RUTUBE HTTP {exc.code}", file=sys.stderr)
    except FileExistsError:
        print("Выберите новый файл", file=sys.stderr)
    except (ValueError, OSError, URLError):
        print("Сбор не завершён. Проверьте сеть, формат ленты и путь.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
