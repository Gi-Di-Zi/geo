"""서울시 전월세가 CSV와 주소·코드 메뉴의 행정안전부 관할 자료에서 월세 통계표를 검산한다.
python3 scripts/rent-statistics.py 전월세가.csv 행정동snapshot.json
"""
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path
from statistics import median


def summarize(contracts, reference):
    # 계약 한 건은 법정동 한 곳에만 기록된다. 복수 법정동을 관할할 때는 원계약부터 합친다.
    areas = defaultdict(dict)
    for row in reference["relations"]:
        code = row["administrativeCode"]
        if code.startswith("11") and code[5:8] != "000" and not row["retiredAt"] and row["verified"]:
            areas[code[:8]][row["legalCode"]] = row["legalName"].split()[-1]

    prices = defaultdict(list)
    for row in contracts:
        if not "20260901" <= row["계약일"] < "20261201":
            continue
        if row["전월세 구분"] != "월세" or row["신규갱신여부"] != "신규":
            continue
        if row["건물용도"] not in ("단독다가구", "연립다세대", "오피스텔"):
            continue
        rent, deposit = int(row["임대료(만원)"]), int(row["보증금(만원)"])
        if rent > 0 and deposit >= 0:
            prices[row["자치구코드"] + row["법정동코드"]].append((rent, deposit))

    yield "행정동코드,법정동,월세중앙값(만원),보증금중앙값(만원),신규계약수"
    for code, legal in sorted(areas.items()):
        sample = [pair for key in legal for pair in prices[key]]
        if len(sample) >= 10:
            monthly, deposits = zip(*sample)
            names = " ".join(sorted(legal.values()))
            yield f"{code},{names},{median(monthly):g},{median(deposits):g},{len(sample)}"


if __name__ == "__main__":
    with open(sys.argv[1], encoding="cp949", newline="") as source:
        snapshot = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
        for line in summarize(csv.DictReader(source), snapshot):
            print(line)
