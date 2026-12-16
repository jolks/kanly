"""Exploratory word feature comparisons. Run python3 scripts/word_features.py."""
import json
import math
import random
import re
from collections import defaultdict
from statistics import mean

from evaluate_words import ROOT, MODELS, auc, events, examples, fit, predict


def features(row, kanji):
    word = row["w"]
    cards = [kanji[c] for c in word if c in kanji]
    entries = [v for v in kanji[row["ch"]]["words"] if v["w"] == word]
    v = max(entries, key=lambda a: a["f"])
    shares = []
    for k in cards:
        entry = next((a for a in k["words"] if a["w"] == word and a["r"] == v["r"]), None)
        if entry:
            shares.append(next((r["share"] for r in k["readings"] if r["r"] == entry["reading"]), 0))
    glosses = {g.strip() for k in cards for a in k["words"] if a["w"] == word for g in a["g"].split(";")}
    tokens = lambda text: set(re.findall("[a-z]+", text.lower())) - {"a", "an", "the", "of", "to"}
    overlap = tokens(" ".join(glosses)) & tokens(" ".join(v.get("senses", [])))
    parts = row["parts"]
    return {
        "length": [len(word)-2, len(v["r"])-4],
        "strokes": [sum(k["strokes"] for k in cards)/10],
        "ranks": [max(k["level"] for k in cards)/1000, mean(k["flevel"] for k in cards)/1000],
        "reading share": [min(shares), mean(shares)],
        "irregular": [int(bool(v.get("special"))), int("っ" in v["r"]), int(len(entries) > 1)],
        "ambiguity": [mean(len(k["readings"]) for k in cards)],
        "gloss": [math.log(len(glosses)), math.log(1+min(map(len, glosses))), int(bool(overlap))],
        "part history": [mean(p is not None for p in parts),
                         *[mean(p[i] if p else .5 for p in parts) for i in [0, 1]]],
    }


def evaluate(rows, folds, indices):
    predictions = [0.] * len(rows)
    for train, test in folds:
        beta = fit([rows[i] for i in train], indices)
        for i in test:
            predictions[i] = predict(beta, rows[i])
    return predictions


def metrics(rows, ids, scores, baseline):
    by_user = defaultdict(list)
    for i in ids:
        by_user[rows[i]["u"]].append(i)
    pairs = [(rows[i]["y"], scores[i]) for i in ids]
    within = [v for group in by_user.values()
              if (v := auc([(rows[i]["y"], scores[i]) for i in group])) is not None]
    loss = lambda i, p: (rows[i]["y"]-p[i])**2
    groups = [(sum(loss(i, scores)-loss(i, baseline) for i in g), len(g)) for g in by_user.values()]
    rng = random.Random(42)
    deltas = sorted(sum(a for a, _ in s)/sum(n for _, n in s)
                    for s in (rng.choices(groups, k=len(groups)) for _ in range(1500)))
    return (mean(loss(i, scores) for i in ids), auc(pairs), mean(within), len(within), deltas[37], deltas[-38])


def main():
    rows = [r for r in examples(events()) if not r["n"]]
    kanji = json.loads((ROOT / "src/data/kanji.json").read_text())["kanji"]
    groups = {}
    for row in rows:
        for name, values in features(row, kanji).items():
            start = len(row["x"])
            row["x"].extend(values)
            groups[name] = tuple(range(start, start+len(values)))
    base = MODELS["skill+frequency"]
    static = sum((v for k, v in groups.items() if k != "part history"), ())
    models = {"base": base, **{k: base+v for k, v in groups.items()},
              "all static": base+static, "static+parts": base+static+groups["part history"],
              "base+vocab skill": base+(1,), "static+vocab skill": base+(1,)+static}
    cutoff = int(.7*len(rows))
    train, test = list(range(cutoff)), list(range(cutoff, len(rows)))
    seen = {rows[i]["w"] for i in train}
    unseen = [i for i in test if rows[i]["w"] not in seen]
    all_ids = train+test
    def grouped(key):
        keys = sorted({r[key] for r in rows})
        random.Random(42).shuffle(keys)
        fold = {k: i % 5 for i, k in enumerate(keys)}
        return [([i for i in all_ids if fold[rows[i][key]] != f],
                 [i for i in all_ids if fold[rows[i][key]] == f]) for f in range(5)]

    for target in ["y", "reading", "meaning"]:
        sample = [dict(r, y=r[target]) for r in rows]
        print(target, "Brier AUC within mixed-users 95% learner bootstrap delta Brier vs base")
        for split, cv in [("time", [(train, test)]), ("5-fold learner", grouped("u")), ("5-fold word", grouped("w"))]:
            print(split)
            baseline = evaluate(sample, cv, base)
            skill = evaluate(sample, cv, base+(1,))
            for name, idx in models.items():
                scores = evaluate(sample, cv, idx)
                def show(ids, ref=baseline):
                    return " ".join(f"{n:.4f}" if isinstance(n, float) else str(n)
                                    for n in metrics(sample, ids, scores, ref))
                print(name, show(test if split == "time" else all_ids),
                      "unseen "+show(unseen) if split == "time" and target == "y" else "")
                if name == "static+vocab skill":
                    print("vs vocab skill", show(test if split == "time" else all_ids, skill))


if __name__ == "__main__":
    main()
