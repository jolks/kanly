"""Evaluate typed vocabulary predictions. Run with python3 scripts/evaluate_words.py.

Reads PostHog credentials from the environment or progress.local/posthog.env.
Only aggregate diagnostics are printed. No typed answers or raw IDs are requested.
"""
import json
import math
import os
import random
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
MODELS = {
    "constant": (),
    "frequency": (0, 2),
    "skill": (0, 4),
    "skill+frequency": (0, 2, 4),
    "+hardest kanji": (0, 2, 3, 4),
    "+word history": (0, 1, 2, 3, 4),
}


def events(until="2026-12-14 12:05:00"):
    from datetime import datetime
    until = datetime.strptime(until, "%Y-%m-%d %H:%M:%S").isoformat(sep=" ")
    env = {}
    path = ROOT / "progress.local/posthog.env"
    if path.exists():
        env.update(line.strip().split("=", 1) for line in path.read_text().splitlines() if line.startswith("POSTHOG_"))
    env.update(os.environ)
    sql = f"""select timestamp, event, cityHash64(distinct_id), properties.in, properties.el,
             properties.word, properties.meaning=true, properties.reading=true
             from events where event in ('quiz','overrule')
             and timestamp < '{until}'
             order by timestamp, uuid limit 50000"""
    url = f"https://eu.posthog.com/api/projects/{env['POSTHOG_PROJECT_ID']}/query/"
    body = json.dumps({"query": {"kind": "HogQLQuery", "query": sql}}).encode()
    headers = {"Authorization": "Bearer " + env["POSTHOG_PERSONAL_API_KEY"], "Content-Type": "application/json"}
    with urllib.request.urlopen(urllib.request.Request(url, body, headers), timeout=60) as response:
        result = json.load(response)
    if result.get("hasMore") or len(result["results"]) >= 50000:
        raise ValueError("Incomplete event history")
    return result["results"]


def examples(rows):
    kanji = json.loads((ROOT / "src/data/kanji.json").read_text())["kanji"]
    seen = set()
    skill, history, counts = defaultdict(list), defaultdict(list), defaultdict(list)
    pending = {}
    parts = defaultdict(dict)
    data = []

    def rate(grades):
        return (sum(grades) + 2) / (len(grades) + 5)

    for t, event, u, mode, ch, w, meaning, reading in rows:
        key = (u, w)
        if event == "overrule":
            if key in pending:
                row, index, corrected = pending.pop(key)
                row["corrected_at"] = t
                row["meaning"] = 1
                row["y"] = counts[key][-1] = corrected
                if index is not None:
                    history[u][index] = corrected
            continue
        y = int(bool(meaning and reading))
        if not w:
            if mode == "learn" and (u, ch) not in seen:
                seen.add((u, ch))
                skill[u].append(y)
            if ch in kanji:
                parts[u][ch] = (int(bool(meaning)), int(bool(reading)))
            continue
        freq = max((v["f"] for v in kanji.get(ch, {}).get("words", []) if v["w"] == w), default=0)
        rank = max(kanji.get(c, {}).get("level", 0) for c in w)
        x = [1, rate(history[u]), math.log1p(freq), rank / 1000, rate(skill[u])]
        previous = counts[key]
        row = dict(t=t, u=u, w=w, x=x, y=y, n=len(previous), right=sum(previous))
        row.update(ch=ch, reading=int(bool(reading)), meaning=int(bool(meaning)),
                   parts=[parts[u].get(c) for c in w if c in kanji])
        data.append(row)
        pending[key] = row, None if previous else len(history[u]), int(bool(reading))
        if not previous:
            history[u].append(y)
        previous.append(y)
    return data


def predict(beta, row):
    return 1 / (1 + math.exp(-sum(a * b for a, b in zip(beta, row["x"]))))


def fit(train, features):
    """Logistic regression with unit L2 penalty including intercept, as in the initial fit."""
    if not features:
        p = mean(r["y"] for r in train)
        return [math.log(p / (1 - p))]
    beta = [0.] * len(train[0]["x"])
    for _ in range(14):
        # Newton step. Solve the small positive definite system by elimination.
        matrix = [[float(i == j) for j in features] + [-beta[i]] for i in features]
        for row in train:
            p, x = predict(beta, row), row["x"]
            for line, i in zip(matrix, features):
                line[-1] += x[i] * (row["y"] - p)
                for col, j in enumerate(features):
                    line[col] += x[i] * x[j] * p * (1 - p)
        for j, line in enumerate(matrix):
            pivot = [v / line[j] for v in line]
            for i, other in enumerate(matrix):
                if i != j:
                    matrix[i] = [v - other[j] * z for v, z in zip(other, pivot)]
            matrix[j] = pivot
        for line, i in zip(matrix, features):
            beta[i] += line[-1]
        if max(abs(line[-1]) for line in matrix) < 1e-8:
            break
    return beta


def auc(pairs):
    neg = Counter(p for y, p in pairs if not y)
    pos = Counter(p for y, p in pairs if y)
    if not pos or not neg:
        return None
    wins = below = 0
    for p in sorted(pos.keys() | neg.keys()):
        wins += pos[p] * (below + neg[p] / 2)
        below += neg[p]
    return wins / (pos.total() * neg.total())


def report(label, rows, predictions):
    groups = defaultdict(list)
    for r, p in zip(rows, predictions, strict=True):
        groups[r["u"]].append((r["y"], p))
    pairs = [pair for g in groups.values() for pair in g]
    within = [a for g in groups.values() if (a := auc(g)) is not None]
    if not pairs:
        return
    print(label, "n/users/mixed", len(rows), len(groups), len(within), "actual/pred/Brier/AUC/within",
          *(f"{v:.3f}" if v is not None else "-" for v in
            (mean(y for y, p in pairs), mean(predictions), mean((y-p)**2 for y,p in pairs),
             auc(pairs), mean(within) if within else None)))


def compare(rows, folds):
    for name, features in MODELS.items():
        scores = []
        for train, test in folds:
            beta = fit(train, features)
            scores.extend(predict(beta, r) for r in test)
        report(name, rows, scores)


def main():
    data = examples(events())
    first = [r for r in data if not r["n"]]
    print("first attempts, words, successes", len(first), len({r["w"] for r in first}), sum(r["y"] for r in first))
    print("leave one learner out")
    folds = [([r for r in first if r["u"] != u], [r for r in first if r["u"] == u])
             for u in sorted({r["u"] for r in first})]
    compare([r for _, test in folds for r in test], folds)

    cutoff = first[int(.7 * len(first))]["t"]
    train = [r for r in first if r["t"] < cutoff]
    test = [r for r in first if r["t"] >= cutoff]
    print("chronological split", cutoff, len(train), len(test))
    compare(test, [(train, test)])
    beta = fit(train, MODELS["skill+frequency"])
    print("training coefficients", [round(v, 3) for v in beta])
    users = {r["u"] for r in train}
    words = {r["w"] for r in train}
    for name, subset in [
        ("new vocabulary learners", [r for r in test if r["u"] not in users]),
        ("unseen words", [r for r in test if r["w"] not in words]),
        ("both unseen", [r for r in test if r["u"] not in users and r["w"] not in words]),
        ("repeats", [r for r in data if r["n"] and r["t"] >= cutoff]),
    ]:
        prior = [predict(beta, r) for r in subset]
        report(name, subset, prior)
        if name == "repeats":
            report("with three prior attempts", subset, [(3*p+r["right"])/(3+r["n"]) for p,r in zip(prior,subset)])

    # Paired learner bootstrap, conditional on the fitted training models.
    skill = fit(train, MODELS["skill"])
    by_user = defaultdict(list)
    for r in test:
        by_user[r["u"]].append((predict(beta, r)-r["y"])**2 - (predict(skill, r)-r["y"])**2)
    rng = random.Random(42)
    groups = list(by_user.values())
    diff = sorted(sum(map(sum, sample))/sum(map(len, sample))
                  for sample in (rng.choices(groups, k=len(groups)) for _ in range(3000)))
    print("Brier difference adding frequency, 95% bootstrap interval", round(diff[75],4), round(diff[-76],4))


if __name__ == "__main__":
    main()
