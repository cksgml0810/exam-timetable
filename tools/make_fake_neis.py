"""가짜 나이스 '학생편성현황' 엑셀 만들기 (연습·테스트용, 이름은 모두 무작위)

python3 tools/make_fake_neis.py 1 15 out1.xlsx   # 1학년 15개 반: 공통과목(반 단위)
python3 tools/make_fake_neis.py 3 13 out3.xlsx   # 3학년 13개 반: 선택과목(여러 반 섞인 분반)
"""
import random
import sys

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill

YEAR, SEM = 2027, 1
SUR = '김김김김이이이박박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진나엄원천방공현변'
GIV = '민서지수하은도윤준예현우진아연유채건시영다소태정원주호성재희승혜나경동규한빈라린율온결솔찬'


def names(n, rnd):
    out, seen = [], set()
    while len(out) < n:
        nm = rnd.choice(SUR) + rnd.choice(GIV) + rnd.choice(GIV)
        if nm[1] == nm[2] or nm in seen:
            continue
        seen.add(nm)
        out.append(nm)
    return out


def students(grade, classes, rnd):
    pool = names(classes * 32, rnd)
    out = []
    for c in range(1, classes + 1):
        for no in range(1, rnd.randint(27, 31) + 1):
            out.append({'cls': c, 'no': no, 'name': pool.pop()})
    return out


def class_subject(rows, grade, group, subject, studs, classes=None):
    """반 단위 과목: n반 학생 → 'n(g학년 n반)' 분반"""
    for s in studs:
        if classes is None or s['cls'] in classes:
            rows.append((group, subject, f"{s['cls']}({grade}학년 {s['cls']}반)", s))


def mixed_subject(rows, grade, group, subject, members, classes, size=30):
    """선택 과목: 고른 학생을 반·번호순으로 고르게 나눠 분반. 분반 강의실은 그 분반에 가장 많은 반 교실(겹치면 다음 반)"""
    members = sorted(members, key=lambda s: (s['cls'], s['no']))
    if not members:
        return
    k = max(1, -(-len(members) // 33), round(len(members) / size))
    used = set()
    i = 0
    for g in range(k):
        n = len(members) // k + (1 if g < len(members) % k else 0)
        part = members[i:i + n]
        i += n
        cnt = {}
        for s in part:
            cnt[s['cls']] = cnt.get(s['cls'], 0) + 1
        order = sorted(cnt, key=lambda c: (-cnt[c], c)) + list(range(1, classes + 1))
        room = next(c for c in order if c not in used)
        used.add(room)
        for s in part:
            rows.append((group, subject, f'{room}({grade}학년 {room}반)', s))


def grade1(classes, rnd):
    studs = students(1, classes, rnd)
    rows = []
    for group, subj in [('국어', '공통국어1(4)'), ('수학', '공통수학1(4)'), ('영어', '공통영어1(4)'),
                        ('사회(역사/도덕포함)', '한국사1(3)'), ('사회(역사/도덕포함)', '통합사회1(4)'),
                        ('과학', '통합과학1(4)'), ('과학', '과학탐구실험1(1)'), ('체육', '체육1(2)'),
                        ('기술·가정/정보', '정보(2)')]:
        class_subject(rows, 1, group, subj, studs)
    half = set(range(1, classes + 1, 2))
    class_subject(rows, 1, '예술', '음악(2)', studs, half)
    class_subject(rows, 1, '예술', '미술(2)', studs, set(range(1, classes + 1)) - half)
    return rows


def grade3(classes, rnd):
    studs = students(3, classes, rnd)
    rows = []
    for group, subj in [('국어', '독서와 작문(3)'), ('영어', '영어 독해와 작문(3)'), ('체육', '스포츠 생활2(2)')]:
        class_subject(rows, 3, group, subj, studs)
    hum = classes // 2  # 앞쪽 반은 인문, 뒤쪽 반은 자연 성향
    social = ['사회와 문화(3)', '윤리와 사상(3)', '세계시민과 지리(3)', '경제(3)', '정치(3)']
    science = ['물리학(3)', '화학(3)', '생명과학(3)', '지구과학(3)']
    picks = {}
    for s in studs:
        human = s['cls'] <= hum
        p = {}
        r = rnd.random()
        p['수학'] = ('확률과 통계(4)' if r < .85 else '미적분Ⅱ(4)') if human else ('미적분Ⅱ(4)' if r < .65 else '기하(4)' if r < .85 else '확률과 통계(4)')
        pool = social if (human and rnd.random() < .9) or (not human and rnd.random() < .1) else science
        p['탐구'] = rnd.sample(pool, 2)
        p['외국어'] = rnd.choices(['일본어 회화(2)', '중국어 회화(2)', '한문 고전 읽기(2)'], [5, 3, 2])[0]
        p['예술'] = rnd.choice(['음악 감상과 비평(2)', '미술 창작(2)'])
        picks[id(s)] = p
    groups = {'수학': '수학', '외국어': '제2외국어/한문', '예술': '예술'}
    subjects = {}
    for s in studs:
        p = picks[id(s)]
        for key in ('수학', '외국어', '예술'):
            subjects.setdefault((groups[key], p[key]), []).append(s)
        for t in p['탐구']:
            subjects.setdefault(('사회(역사/도덕포함)' if t in social else '과학', t), []).append(s)
    for (group, subj), members in subjects.items():
        mixed_subject(rows, 3, group, subj, members, classes)
    return rows


def write(grade, rows, path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'empty0'
    ws.append(['개설 과목', None, None, None, None, None, '편성 학생'])
    ws.merge_cells('A1:F1')
    ws.merge_cells('G1:J1')
    ws.append(['학년도', '학기', '학년', '편제명', '개설과목(학점)', '개설강의실', '계열/학년/학과', '반', '번호', '성명'])
    head = PatternFill('solid', fgColor='DDEBF7')
    for r in (1, 2):
        for c in range(1, 11):
            ws.cell(r, c).font = Font(bold=True)
            ws.cell(r, c).fill = head
            ws.cell(r, c).alignment = Alignment(horizontal='center')
    order = {}
    for group, subj, room, s in rows:
        order.setdefault((group, subj), len(order))
    rows.sort(key=lambda x: (order[(x[0], x[1])], int(x[2].split('(')[0]), x[3]['cls'], x[3]['no']))
    for group, subj, room, s in rows:
        ws.append([str(YEAR), str(SEM), str(grade), group, subj, room, f'{grade}학년', f"{s['cls']}반", str(s['no']), s['name']])
    for col, w in zip('ABCDEFGHIJ', [7, 5, 5, 16, 20, 15, 12, 6, 6, 9]):
        ws.column_dimensions[col].width = w
    wb.save(path)


if __name__ == '__main__':
    grade, classes, path = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
    rnd = random.Random(f'{grade}-{classes}')
    rows = grade1(classes, rnd) if grade == 1 else grade3(classes, rnd)
    write(grade, rows, path)
    print(path, len({(r[3]['cls'], r[3]['no']) for r in rows}), '명,', len({r[1] for r in rows}), '과목')
