import os
import unittest
import json
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch
from datetime import datetime, timezone

from telegram_public import Preview
from daily import commands
from media_mcp import media_summary, media_posts


class ConnectorTests(unittest.TestCase):
    def test_isolation(self):
        with TemporaryDirectory() as root, patch.dict(os.environ, {'VK_SERVICE_KEY':'fixture-vk','MAX_BOT_TOKEN':'fixture-max'},clear=True):
            jobs=list(commands(Path(root),datetime(2026,12,18,tzinfo=timezone.utc)))
            for platform,cmd,env in jobs:
                self.assertNotIn('fixture-',str(cmd))
                self.assertEqual('MAX_BOT_TOKEN' in env,platform=='max')
                self.assertEqual('VK_SERVICE_KEY' in env,platform=='vk')

    def test_telegram(self):
        page=Preview()
        page.feed('<div data-post="producer_goroda/7">private<span class="tgme_widget_message_views">1.2K</span></div>')
        self.assertEqual(page.rows[7]['views_display'],'1.2K')
        self.assertNotIn('private',str(page.rows))
        with self.assertRaises(ValueError):
            page.feed('<div data-post="other/8"></div>')

    def test_snapshot_identity(self):
        with TemporaryDirectory() as root, patch.dict(os.environ, {'PG_MEDIA_DIR':root,'MAX_CHAT_ID':'-42'},clear=True):
            base={'collected_at':'2026-12-18T00:00:00Z','channel_id':'-42','from':1796072400,'until_exclusive':1798740000}
            data=dict(base,platform='max',posts=[{'post_id':'mid.abc','date':1796072410,'views':None}],participants_count=3)
            path=Path(root)/'max-example.json'
            path.write_text(json.dumps(data))
            result=media_summary('max','2026-12')
            self.assertIsNone(result['views'])
            self.assertEqual(result['participants_at_snapshot'],3)
            path.write_text(json.dumps(dict(data,channel_id='-43')))
            with self.assertRaises(ValueError):
                media_summary('max')
            video={'published_at':'2026-12-03T00:00:00Z','id':'a'*32,'comments':0,'views':3}
            data=dict(base,platform='rutube',channel_id=73028462,videos=[video],checks={'channel_source':'confirmed_id'},to='2026-12-18')
            (Path(root)/'rutube-example.json').write_text(json.dumps(data))
            self.assertEqual(media_posts('rutube')['items'][0]['comments'],0)
            data['channel_id']=99
            (Path(root)/'rutube-example.json').write_text(json.dumps(data))
            with self.assertRaises(ValueError):
                media_posts('rutube')
