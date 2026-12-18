"""Public counters at observation time. No bodies, accounts or credentials."""
from datetime import datetime, timezone
from telegram_public import public_page
import json
import time

def snapshot(start='2026-09-01', pages=30):
    cutoff=datetime.fromisoformat(start+'T00:00:00+03:00')
    seen={}
    cursor=0
    now=datetime.now(timezone.utc).isoformat(timespec='seconds')
    for _ in range(pages):
        rows=public_page(cursor).rows.values()
        next_id=min(r['post_id'] for r in rows)
        if cursor and next_id>=cursor:
            raise ValueError('Cursor did not advance')
        cursor=next_id
        for r in rows:
            if not r.get('published_at'):
                continue
            if datetime.fromisoformat(r['published_at'])>=cutoff:
                seen[r['post_id']]=[now,r['post_id'],r['published_at'],r.get('views_display') or '',r['url']]
        if all(r.get('published_at') and datetime.fromisoformat(r['published_at'])<cutoff for r in rows) or cursor<=1:
            break
        time.sleep(0.6)
    return [seen[k] for k in sorted(seen)]

if __name__=='__main__':
    print(json.dumps(snapshot()))
