import unittest
import autumn as a


def sample(key,values):
    return {'columnHeaders':[{'name':k} for k in [key]+a.METRICS],'rows':values}


class TestReport(unittest.TestCase):
    def test_calendar(self):
        day=sample('day',[[k,0,0,0,0] for k in a.DAYS])
        result=a.report(day,sample('video',[]))
        self.assertEqual(len(result['daily']),91)
        self.assertFalse(result['missing'])
        self.assertEqual(a.DAYS[-1],'2026-11-30')
        day['rows'].pop()
        self.assertEqual(a.report(day,sample('video',[]))['missing'],['2026-11-30'])

    def test_invalid(self):
        for row in [['2026-12-01',0,0,0,0], [a.DAYS[0],None,0,0,0], [a.DAYS[0],1]]:
            with self.assertRaises(ValueError):
                a.rows(sample('day',[row]),'day')

    def test_duplicate(self):
        with self.assertRaises(ValueError):
            a.rows(sample('day',[[a.DAYS[0],1,1,1,1]]*2),'day')
