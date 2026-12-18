import importlib.util
import unittest
from datetime import date
from pathlib import Path

spec = importlib.util.spec_from_file_location("rutube_collect", Path(__file__).with_name("collect.py"))
rt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rt)


def video(i, stamp):
    return {"id": f"{i:032x}", "author": {"id": 73028462}, "created_ts": stamp, "duration": "30"}


def run(pages):
    return rt.collect("https://rutube.ru/channel/73028462/", date(2026, 9, 1),
                      date(2026, 11, 30), lambda url: pages.pop(0), lambda _: None)


class TestRutube(unittest.TestCase):
    def test_calendar(self):
        first = video(1, "2026-08-31T21:00:00Z")
        last = dict(video(2, "2026-12-01T10:00:00Z"), publication_ts="2026-11-30T20:59:59Z", hits="0")
        pages = [{"results": [video(3, "2026-11-30T21:00:00Z"), first], "has_next": True},
                 {"results": [first, last, video(4, "2026-08-31T20:59:59Z")], "has_next": False}]
        result = run(pages)
        self.assertEqual([x["views"] for x in result["videos"]], [None, 0])
        self.assertEqual(result["checks"]["created_date_fallbacks"], 1)
        self.assertEqual(result["checks"]["duplicates"], 1)

    def test_fail_closed(self):
        v = video(1, "2026-09-01T00:00:00Z")
        for bad in [dict(v, author={"id": 456}), dict(v, id="bad"), dict(v, created_ts="2026-10-10")]:
            with self.assertRaises(ValueError):
                run([{"results": [bad], "has_next": False}])
        for page in [{}, {"results": []}, {"results": [], "has_next": True}]:
            with self.assertRaises(ValueError):
                run([page])
        with self.assertRaises(ValueError):
            run([{"results": [v], "has_next": True}, {"results": [v], "has_next": False}])

    def test_no_external_hosts(self):
        for bad in ["https://example.org/channel/123", "123?a=b", "0", "https://rutube.ru/video/123"]:
            with self.assertRaises(ValueError):
                rt.channel_number(bad)

    def test_identity_only(self):
        def get(url):
            self.assertIn("/person/73028462/", url)
            return {"results":[video(1,"2026-01-01T00:00:00Z")]}
        self.assertEqual(rt.check_channel(get),73028462)
        for items in ([], [{"author":{"id":123}}], [None]):
            with self.assertRaises(ValueError):
                rt.check_channel(lambda url:{"results":items})

    def test_channel_pinned(self):
        with self.assertRaises(ValueError):
            rt.collect(123,date.today(),date.today(),lambda url:self.fail("unexpected request"))
