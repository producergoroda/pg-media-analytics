"""Read-only Google YouTube Analytics report. Keep Google credentials outside GitHub."""
import json
import os
import sys
import urllib.parse
import urllib.request
from datetime import date, timedelta

CHANNEL = 'UC1ch4tjW3uqyrYhiXmoYVMQ'
METRICS = ['views','estimatedMinutesWatched','subscribersGained','subscribersLost']
DAYS = [(date(2026,9,1)+timedelta(days=i)).isoformat() for i in range(91)]


def query(dimension):
    params = dict(ids='channel=='+CHANNEL, startDate=DAYS[0], endDate=DAYS[-1],
                  dimensions=dimension, metrics=','.join(METRICS),
                  sort='day' if dimension=='day' else '-views')
    if dimension=='video':
        params['maxResults']=200
    return 'https://youtubeanalytics.googleapis.com/v2/reports?'+urllib.parse.urlencode(params)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def request(dim):
    req=urllib.request.Request(query(dim),headers={'Authorization':'Bearer '+os.environ['YT_ACCESS_TOKEN']})
    with urllib.request.build_opener(NoRedirect).open(req,timeout=30) as reply:
        return json.load(reply)


def rows(data,dim):
    if [x['name'] for x in data['columnHeaders']]!=[dim]+METRICS:
        raise ValueError('unexpected schema')
    result={}
    for key,*values in data.get('rows',[]):
        if key in result or (dim=='day' and key not in DAYS):
            raise ValueError('duplicate or invalid key')
        if len(values)!=len(METRICS) or any(type(v) not in (int,float) or v<0 for v in values):
            raise ValueError('invalid values')
        result[key]=dict(zip(METRICS,values))
    return result


def report(daily,video):
    days=rows(daily,'day')
    videos=rows(video,'video')
    return dict(channel=CHANNEL,source='YouTube Analytics API',daily=days,
                missing=[d for d in DAYS if d not in days],videos=videos,
                video_limit_reached=len(videos)==200)


if __name__=='__main__':
    if not os.environ.get('YT_ACCESS_TOKEN'):
        sys.exit('YouTube read-only authorization required')
    if sys.stdout.isatty() or os.environ.get('GITHUB_ACTIONS'):
        sys.exit('Private output only')
    try:
        data=report(request('day'),request('video'))
    except Exception as exc:
        sys.exit('Report failed: '+type(exc).__name__)
    json.dump(data,sys.stdout,allow_nan=False)
