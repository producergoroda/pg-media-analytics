"""Read-only, local MCP. No network listener and no publisher credentials."""
import json
import os
import re
from datetime import datetime
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo
from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations
from telegram_public import public_page, CHANNEL

server = FastMCP("PG Media Analytics", log_level="ERROR")
readonly = ToolAnnotations(readOnlyHint=True, destructiveHint=False, openWorldHint=False)
Platform = Literal["vk", "max", "rutube"]
TZ = ZoneInfo("Europe/Moscow")


def when(value):
    if type(value) is int:
        return datetime.fromtimestamp(value, TZ)
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("Timezone required")
    return dt.astimezone(TZ)


def load(platform):
    root = Path(os.environ["PG_MEDIA_DIR"]).resolve(strict=True)
    if root.stat().st_mode & 0o077 or root.stat().st_uid != os.getuid():
        raise ValueError("Private snapshot directory required")
    snapshots = []
    for path in root.glob(platform + "-*.json"):
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 32*1024*1024:
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        if platform == "vk":
            if data.get("group_id") != 233032708 or data.get("screen_name") != "producer_goroda":
                continue
        else:
            expected = os.getenv("MAX_CHAT_ID" if platform=="max" else "RUTUBE_CHANNEL_ID")
            if data.get("platform") != platform:
                continue
            auto = platform=="rutube" and data.get("checks",{}).get("channel_source")=="two_episodes"
            if (not expected and not auto) or (expected and str(data.get("channel_id")) != expected):
                continue
        snapshots.append((when(data["collected_at"]), data))
    if not snapshots:
        raise ValueError("No matching verified snapshot")
    return max(snapshots, key=lambda x:x[0])


def counter(value):
    return value if type(value) is int and value >= 0 else None


def read_posts(platform, month):
    if month and not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", month):
        raise ValueError("Month must be YYYY-MM")
    timestamp, data = load(platform)
    rows = []
    seen = set()
    for entry in data["videos" if platform=="rutube" else "posts"]:
        key = str(entry["id" if platform=="rutube" else "post_id"])
        if not re.fullmatch(r"[A-Za-z0-9_.:-]{1,256}",key) or key in seen:
            raise ValueError("Invalid or duplicate ID")
        seen.add(key)
        dt = when(entry["published_at" if platform=="rutube" else "date"])
        if month and month != dt.strftime("%Y-%m"):
            continue
        row = dict(id=key, published_at=dt.isoformat(), views=counter(entry.get("views")))
        if platform=="vk":
            row.update({name:counter(entry.get(name)) for name in ("likes","comments","reposts")})
            row["url"] = "https://vk.ru/wall-233032708_"+key
        if platform=="rutube":
            if not re.fullmatch(r"[a-f0-9]{32}", key):
                raise ValueError("Invalid video")
            row["comments"]=counter(entry.get("comments"))
            row["duration_seconds"]=counter(entry.get("duration_seconds"))
            row["url"] = "https://rutube.ru/video/"+key+"/"
        rows.append(row)
    rows.sort(key=lambda x:x["published_at"],reverse=True)
    result = dict(platform=platform, snapshot_msk=timestamp.isoformat(), month=month,
                  posts=len(rows), source_start=data.get("from"),
                  note="Накопленные счётчики публикаций на дату замера. Просмотры не означают охват.")
    if platform=="rutube":
        result["source_end_inclusive"]=data["to"]
    else:
        result["source_end_exclusive"]=data["until_exclusive"]
    if platform=="max":
        result["participants_at_snapshot"]=counter(data.get("participants_count"))
    if platform=="vk":
        result["wall_read_ok"]=data.get("checks",{}).get("wall") is True
        result["snapshot_days_received"]=len(data.get("days",[]))
        result["snapshot_reach_rows"]=len(data.get("reach",[]))
    return result,rows


@server.tool(annotations=readonly)
def media_summary(platform: Platform, month: str="") -> dict[str,object]:
    """Summarize the newest local snapshot by publication month (YYYY-MM MSK). Missing metrics are null."""
    result,rows=read_posts(platform,month)
    for field in ("views","likes","comments","reposts"):
        values=[r[field] for r in rows if r.get(field) is not None]
        result[field]=sum(values) if values else None
        result[field+"_available"]=len(values)
    return result


@server.tool(annotations=readonly)
def media_posts(platform: Platform, month: str="", offset: int=0, limit: int=30) -> dict[str,object]:
    """Read one page of publication counters, newest first. Month YYYY-MM MSK, maximum 100 rows."""
    if offset < 0 or not 1 <= limit <= 100:
        raise ValueError("Invalid page")
    result,rows=read_posts(platform,month)
    result["items"]=rows[offset:offset+limit]
    return result


@server.tool(annotations=ToolAnnotations(readOnlyHint=True, destructiveHint=False, openWorldHint=True))
def telegram_public(before: int=0, check_only: bool=True) -> dict[str,object]:
    """Check public channel identity. With check_only=false return public post links and rounded view labels only."""
    page=public_page(before)
    result=dict(channel=CHANNEL,title=page.title,verified=True)
    if not check_only:
        if before and min(page.rows)>=before:
            raise ValueError("No cursor progress")
        result["items"]=list(page.rows.values())
        result["next_before"]=min(page.rows)
    return result


if __name__=="__main__":
    server.run(transport="stdio")
