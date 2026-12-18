import importlib.util
import json
from datetime import date
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location("max_collect", Path(__file__).with_name("collect.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

START = date(2026, 9, 1)
END = date(2026, 11, 30)
LOW, HIGH = 1788210000000, 1796072400000
CHAT = dict(chat_id=-5, title="Example", status="active", type="channel", participants_count=17)


def msg(n, ts, views=None):
    return {"recipient": {"chat_id": -5, "chat_type": "channel"}, "timestamp": ts,
            "body": {"mid": str(n), "text": "PRIVATE"}, "stat": {"views": views},
            "url": "https://max.ru/join/PRIVATE"}


class TestMAX(unittest.TestCase):
    def test_collection(self):
        pages = [[msg(0, HIGH)] + [msg(i, HIGH-i, 0) for i in range(1, 100)],
                 [msg(99, HIGH-99, 0), msg("mid.abc.123", LOW), msg(101, LOW-1)]]
        cursors = []

        def get(path, **params):
            if path == "/chats/-5":
                return CHAT
            self.assertEqual(path, "/messages")
            cursors.append(params["from"])
            return {"messages": pages.pop(0)}
        data = m.collect(get, -5, "Example", START, END)
        self.assertEqual(cursors, [HIGH, HIGH-98])
        self.assertEqual(len(data["posts"]), 100)
        self.assertEqual(data["participants_count"], 17)
        self.assertEqual(data["posts"][0]["post_id"], "mid.abc.123")
        self.assertIsNone(data["posts"][0]["views"])
        self.assertEqual(data["posts"][1]["views"], 0)
        self.assertNotIn("PRIVATE", json.dumps(data))

    def test_identity(self):
        for attrs in [{"title":"Other"}, {"chat_id":-2}, {"type":"dialog"}, {"status":"left"}]:
            with self.assertRaises(m.Failure):
                m.collect(lambda _: CHAT | attrs, -5, "Example", START, END)

    def test_no_silent_truncation(self):
        def get(path, **kw):
            return CHAT if "chats" in path else {"messages":[msg(i,HIGH-1) for i in range(100)]}
        with self.assertRaises(m.Failure):
            m.collect(get, -5, "Example", START, END)

    def test_discovery(self):
        def get(path, **params):
            if path == "/updates":
                self.assertNotIn("marker", params)
                return {"updates":[{"update_type":"bot_added","chat_id":-5}]}
            return CHAT
        self.assertEqual(m.discover(get), -5)

    def test_atomic_save(self):
        with tempfile.TemporaryDirectory() as dest:
            file = Path(dest) / "max.json"
            m.save(file, {"posts":[]})
            self.assertEqual(file.stat().st_mode & 0o777, 0o600)
            self.assertEqual(json.loads(file.read_text()), {"posts":[]})

    def test_redaction(self):
        with patch.object(m, "build_opener") as op:
            op.return_value.open.side_effect = HTTPError("url", 401, "PRIVATE", {}, None)
            with self.assertRaises(m.Failure) as error:
                m.client("PRIVATE")("/chats/-5")
            self.assertEqual(str(error.exception), "MAX HTTP 401")
            request = op.return_value.open.call_args.args[0]
            self.assertEqual(request.full_url,"https://platform-api2.max.ru/chats/-5")
            self.assertEqual(request.get_header("Authorization"),"PRIVATE")
            self.assertIsNone(m.NoRedirect().redirect_request())


if __name__ == "__main__":
    unittest.main()
