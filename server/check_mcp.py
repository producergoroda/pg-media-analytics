"""Smoke test the real MCP protocol with an operator-provided VK snapshot."""
import asyncio
import os
import sys
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def main():
    params=StdioServerParameters(command=sys.executable,args=[str(Path(__file__).with_name('media_mcp.py'))],
        env={k:os.environ[k] for k in ('PG_MEDIA_DIR','HTTPS_PROXY','https_proxy','SSL_CERT_FILE') if k in os.environ})
    async with stdio_client(params) as (read,write), ClientSession(read,write) as session:
        await session.initialize()
        tools=(await session.list_tools()).tools
        assert {t.name for t in tools}=={'media_summary','media_posts','telegram_public'}
        assert all(t.annotations.readOnlyHint for t in tools)
        if '--telegram' in sys.argv:
            response=await session.call_tool('telegram_public',{'check_only':True})
            assert not response.isError and response.structuredContent['verified']
            print("Telegram identity confirmed")
            return
        for month in ['', '2026-09','2026-10','2026-11']:
            res=await session.call_tool('media_summary',{'platform':'vk','month':month})
            assert not res.isError
            row=res.structuredContent
            print(month or 'all',row['posts'],row['views'],row['likes'],row['reposts'])
        res=await session.call_tool('media_posts',{'platform':'vk','limit':1})
        assert not res.isError and len(res.structuredContent['items'])<=1
        assert (await session.call_tool('media_posts',{'platform':'../','limit':1})).isError

if __name__=='__main__':
    asyncio.run(main())
