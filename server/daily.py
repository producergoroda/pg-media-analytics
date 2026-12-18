"""One independent collection per platform. Secrets never go into command arguments."""
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
SECRET_NAMES = ('VK_SERVICE_KEY', 'VK_USER_TOKEN', 'MAX_BOT_TOKEN')


def commands(directory, now):
    today = now.astimezone(ZoneInfo("Europe/Moscow")).date()
    start = today - timedelta(days=90)
    stamp = now.strftime("%Y%m%dT%H%M%S%fZ")
    for platform in ('vk', 'max', 'rutube'):
        env = {k: os.environ[k] for k in ('PATH','LANG','SSL_CERT_FILE','HTTPS_PROXY','https_proxy','NO_PROXY','no_proxy') if k in os.environ}
        if platform=='vk':
            env['PG_MEDIA_DIR']=str(directory)
            cmd=['node',str(ROOT/'server/vk.mjs')]
        else:
            lo=start.isoformat()
            flags=('--start','--end') if platform=='max' else ('--from','--to')
            cmd=[sys.executable,'-B',str(ROOT/'integrations'/platform/'collect.py'),
                 flags[0],lo,flags[1],today.isoformat(),'--output',str(directory/(platform+'-'+stamp+'.json'))]
            if platform=='max':
                for name in ('MAX_CHAT_ID','MAX_CHANNEL_TITLE'):
                    env[name]=os.getenv(name,'')
            elif os.getenv('RUTUBE_CHANNEL_ID'):
                cmd.extend(['--channel',os.environ['RUTUBE_CHANNEL_ID']])
        for name in SECRET_NAMES:
            if not name.startswith(platform.upper()+'_'):
                continue
            value=os.getenv(name)
            if os.getenv('CREDENTIALS_DIRECTORY'):
                path=Path(os.environ['CREDENTIALS_DIRECTORY'])/name
                if path.exists():
                    value=path.read_text().strip()
            if value:
                env[name]=value
        yield platform,cmd,env


def main():
    os.umask(0o077)
    directory=Path(os.environ['PG_MEDIA_DIR']).resolve()
    if ROOT==directory or ROOT in directory.parents:
        sys.exit('Use a data directory outside the repository')
    directory.mkdir(mode=0o700,parents=True,exist_ok=True)
    if directory.stat().st_mode & 0o077 or directory.stat().st_uid!=os.getuid():
        sys.exit('PG_MEDIA_DIR must be private')
    failed=False
    for platform,cmd,env in commands(directory,datetime.now(timezone.utc)):
        try:
            status=subprocess.run(cmd,env=env,timeout=900,stdin=subprocess.DEVNULL).returncode
        except (OSError,subprocess.TimeoutExpired):
            status=1
        print(platform, 'ok' if status==0 else 'partial' if platform=='vk' and status==2 else 'failed',flush=True)
        failed=failed or status!=0
    return int(failed)


if __name__=='__main__':
    sys.exit(main())
