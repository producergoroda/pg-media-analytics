"""Convert a PG Media Analytics JSON snapshot into a local CSV, without network access."""
import csv
import json
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

MSK = ZoneInfo("Europe/Moscow")
FIELDS = ("views", "likes", "comments", "reposts")


def export(source, destination):
    data = json.loads(Path(source).read_text(encoding="utf-8-sig"))
    if (data.get("group_id"), data.get("screen_name")) != (233032708, "producer_goroda"):
        raise ValueError("Неверное сообщество")
    collected = datetime.fromisoformat(data["collected_at"].replace("Z", "+00:00")).astimezone(MSK)
    rows = []
    seen = set()
    for post in data["posts"]:
        number = post["post_id"]
        date = datetime.fromtimestamp(post["date"], MSK)
        if type(number) is not int or number < 1 or number in seen:
            raise ValueError("Недопустимый ID или дубль")
        if not data["from"] <= post["date"] < data["until_exclusive"]:
            raise ValueError("Дата за пределами периода")
        seen.add(number)
        counts = [post.get(field) for field in FIELDS]
        if any(n is not None and (type(n) is not int or n < 0) for n in counts):
            raise ValueError("Недопустимый счётчик")
        rows.append([date.isoformat(), f"https://vk.ru/wall-233032708_{number}",
                     *counts, collected.isoformat(timespec="seconds")])
    with Path(destination).open("x", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream, delimiter=";")
        writer.writerow(["Публикация (МСК)", "Ссылка", "Накопленные просмотры",
                         "Лайки", "Комментарии", "Репосты", "Дата замера (МСК)"])
        writer.writerows(sorted(rows))


if __name__ == "__main__":
    export(*sys.argv[1:])
