# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""uv run scripts/benchmark_words.py [--test]

First typed attempt at each spelling per learner. Score both fields correct.
Tune by Brier loss on earlier time blocks only. The final block is opt-in.
All predictions use only previous quiz history, with global parameters frozen
through each block. PostHog data stays in memory. Prints aggregates only.
"""
import argparse
import json
from collections import defaultdict
from datetime import datetime, timezone

import numpy as np
from scipy.optimize import minimize
from scipy.special import expit, logsumexp, ndtr
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

from evaluate_words import ROOT, auc, events, examples
from word_features import features

CUTOFF = "2026-12-14 12:05:00"
END = "2026-12-15 12:50:00"
CS = (.001, .01, .1, 1., 10.)
# Base refits the previous recipe in every fold. C is inverse L2 strength.
GRID = {
    "constant": (0,), "base": (1,), "scaled base": CS, "history": CS,
    "rich logit": CS, "probit": CS, "slip logit": (.01, .1, 1.),
    "interactions": CS, "conditional": CS,
    "Rasch": (.1, 1., 10.), "forest": (3, 10, 30),
    "boosting": ((1, 40), (1, 120), (2, 40), (2, 120)),
}


def rasch(train, test, x, y, strength):
    """Explanatory Rasch: logit = skill + word features + word residual.
    Integrate a normal learner effect with quadrature, updating the posterior
    after each answer. Estimate a shared slope for kanji skill. Word residuals
    have unit Gaussian priors. Unseen spellings get the zero residual.
    """
    n = len(train)
    people = [r["u"] for r in train + test]
    words = [r["w"] for r in train + test]
    _, u = np.unique(people, return_inverse=True)
    _, w = np.unique(words, return_inverse=True)
    # First column is pre-attempt kanji skill. Remaining columns describe the word.
    x = np.column_stack((np.ones(len(x)), x))
    d = x.shape[1]
    nodes, weights = np.polynomial.hermite.hermgauss(31)
    ability = np.sqrt(2) * 1.5 * nodes
    prior = np.log(weights / np.sqrt(np.pi))
    def likelihood(b):
        z = x @ b[:d] + b[d:][w]
        logits = z[:n, None] + ability
        post = np.tile(prior, (max(u)+1, 1))
        np.add.at(post, u[:n], -np.logaddexp(0, (1-2*y[:n, None])*logits))
        norm = logsumexp(post, axis=1)
        return z, logits, post - norm[:, None], norm

    penalty = np.ones(d+max(w)+1)
    penalty[0], penalty[1:d] = 0, 1/strength

    def objective(b):
        _, logits, post, norm = likelihood(b)
        err = ((expit(logits)-y[:n, None])*np.exp(post[u[:n]])).sum(axis=1)
        grad = np.r_[x[:n].T @ err, np.bincount(w[:n], weights=err, minlength=max(w)+1)]
        return -norm.sum() + .5 * penalty @ (b*b), grad + penalty*b

    fit = minimize(objective, np.zeros(len(penalty)), jac=True, method="L-BFGS-B")
    if not fit.success:
        raise RuntimeError(fit.message)
    z, _, post, _ = likelihood(fit.x)
    out = []
    for i in range(n, len(x)):
        p = expit(z[i]+ability)
        out.append(np.exp(post[u[i]]) @ p)
        post[u[i]] += -np.logaddexp(0, (1-2*y[i])*(z[i]+ability))
        post[u[i]] -= logsumexp(post[u[i]])
    return np.array(out)


def link_model(x, y, c, probit):
    """Compare Gaussian CDF and logistic with a fixed 5% slip ceiling."""
    n = len(y)
    x = np.column_stack((np.ones(len(x)), x))

    def link(z):
        if probit:
            return ndtr(z), np.exp(-z*z/2)/np.sqrt(2*np.pi)
        p = expit(z)
        return .95*p, .95*p*(1-p)

    def loss(b):
        p, dp = link(x[:n] @ b)
        p = p.clip(1e-12, 1-1e-12)
        value = -np.sum(y*np.log(p)+(1-y)*np.log1p(-p))
        grad = x[:n].T @ (dp*(p-y)/(p*(1-p)))
        return value + .5*b[1:] @ b[1:]/c, grad + np.r_[0, b[1:]/c]

    fit = minimize(loss, np.zeros(x.shape[1]), jac=True, method="L-BFGS-B")
    if not fit.success:
        raise RuntimeError(fit.message)
    return link(x[n:] @ fit.x)[0]


def predictions(train, test):
    rows = train + test
    n = len(train)
    y = np.array([r["y"] for r in rows], dtype=float)
    read = np.array([r["reading"] for r in train], dtype=bool)
    raw = np.array([r["inputs"] for r in rows])
    # Skill, log frequency, vocabulary accuracy, word features, part history
    x = StandardScaler().fit(raw[:n]).transform(raw)
    cross = np.column_stack([x, *(x[:, i:i+1]*x[:, 3:-3] for i in [0, 2])])
    cross = StandardScaler().fit(cross[:n]).transform(cross)
    def logit(a, c, target=y[:n], mask=slice(None), intercept=True):
        model = LogisticRegression(alpha=1/c, fit_intercept=intercept, max_iter=500)
        model.fit(a[:n][mask], target[mask])
        return model.predict_proba(a[n:])[:, 1]

    def run(name, c):
        if name == "constant":
            return np.full(len(test), y[:n].mean())
        if name == "base":
            return logit(np.column_stack((np.ones(len(rows)), raw[:, :2])), 1, intercept=False)
        if name == "scaled base":
            return logit(x[:, :2], c)
        if name == "history":
            return logit(x[:, :3], c)
        if name == "rich logit":
            return logit(x, c)
        if name in ("probit", "slip logit"):
            return link_model(x, y[:n], c, name == "probit")
        if name == "interactions":
            return logit(cross, c)
        if name == "conditional":
            # P(reading right) times P(meaning right | reading right).
            return logit(x, c, read) * logit(x, c, mask=read)
        if name == "Rasch":
            return rasch(train, test, np.column_stack((x[:, :2], x[:, 3:-3])), y, c)
        if name == "forest":
            model = RandomForestClassifier(n_estimators=150, min_samples_leaf=c, random_state=42)
        elif name == "boosting":
            model = GradientBoostingClassifier(max_depth=c[0], n_estimators=c[1],
                                                learning_rate=.05, min_samples_leaf=10, random_state=42)
        else:
            raise ValueError(name)
        return model.fit(x[:n], y[:n]).predict_proba(x[n:])[:, 1]

    return {name: np.array([run(name, c) for c in grid]) for name, grid in GRID.items()}


def metrics(rows, p, ref):
    y = np.array([r["y"] for r in rows])
    loss = (p-y)**2
    table = defaultdict(list)
    for i, row in enumerate(rows):
        table[row["u"]].append(i)
    within = [a for g in table.values() if (a := auc(list(zip(y[g], p[g])))) is not None]
    # Paired learner bootstrap, conditional on the fitted models.
    delta = loss - (ref-y)**2
    groups = np.array([[delta[g].sum(), len(g)] for g in table.values()])
    ids = np.random.default_rng(42).integers(len(groups), size=(5000, len(groups)))
    diff, count = groups[ids].sum(axis=1).T
    ci = np.quantile(diff/count, [.025, .975])
    p = p.clip(1e-12, 1-1e-12)
    ll = -np.mean(y*np.log(p)+(1-y)*np.log1p(-p))
    return (loss.mean(), ll, auc(list(zip(y, p))), np.mean(within) if within else None,
            len(within), p.mean(), *ci)


def report(title, rows, scores):
    print(title, len(rows), "learners", len({r["u"] for r in rows}),
          "words", len({r["w"] for r in rows}), "correct", sum(r["y"] for r in rows))
    print("Brier logloss AUC within mixed meanPred lowerDelta upperDelta vs base")
    for name, p in scores.items():
        stats = metrics(rows, p, scores["base"])
        print(name, *(f"{v:.4f}" if isinstance(v, float) else v for v in stats))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--test", action="store_true")
    args = parser.parse_args()
    rows = [r for r in examples(events(END if args.test else CUTOFF)) if not r["n"]]
    kanji = json.loads((ROOT / "src/data/kanji.json").read_text())["kanji"]
    for row in rows:
        a = row["x"]
        row["inputs"] = [a[4], a[2], a[1]] + sum(features(row, kanji).values(), [])
    cutoff = datetime.fromisoformat(CUTOFF).replace(tzinfo=timezone.utc)
    dev = [r for r in rows if datetime.fromisoformat(r["t"]) < cutoff]
    if len(dev) != 945:
        raise ValueError("Historical snapshot changed. Check cutoffs before comparing.")
    errors = {name: np.zeros(len(grid)) for name, grid in GRID.items()}
    out = defaultdict(list)
    selection, unseen = [], []
    # First 270 train, next 135 tune, then four 135-answer rolling tests.
    for start in range(270, len(dev), 135):
        train, block = dev[:start], dev[start:start+135]
        assert max(r.get("corrected_at", r["t"]) for r in train) < block[0]["t"]
        choice = {name: int(err.argmin()) for name, err in errors.items()}
        selected = min(errors, key=lambda name: errors[name].min())
        scores = predictions(train, block)
        y = np.array([r["y"] for r in block])
        if start > 270:
            seen = {r["w"] for r in train}
            unseen.extend(r["w"] not in seen for r in block)
            for name in GRID:
                out[name].extend(scores[name][choice[name]])
            selection.extend(scores[selected][choice[selected]])
            print("block", start, "selected", selected, "Brier", round(np.mean((y-selection[-len(y):])**2),4))
        for name in GRID:
            errors[name] += ((scores[name]-y)**2).sum(axis=1)
    results = {name: np.array(p) for name, p in out.items()}
    results["rolling selection"] = np.array(selection)
    report("rolling", dev[405:], results)
    winner = min(errors, key=lambda name: errors[name].min())
    choices = {name: int(err.argmin()) for name, err in errors.items()}
    print("winner", winner, "settings", {k: GRID[k][i] for k, i in choices.items()})
    report("unseen words", [r for r, keep in zip(dev[405:], unseen) if keep],
           {k: results[k][unseen] for k in dict.fromkeys(["base", "history", "rich logit", winner, "rolling selection"])})
    print("Rasch vs rich logit, rolling Brier difference CI",
          metrics(dev[405:], results["Rasch"], results["rich logit"])[-2:])
    for lo, hi in [(0, .1), (.1, .3), (.3, .5), (.5, .7), (.7, 1)]:
        group = [(p, r["y"]) for p, r in zip(results[winner], dev[405:]) if lo <= p < hi]
        if group:
            print("rolling calibration", lo, hi, len(group), np.mean(group, axis=0).round(3))
    if args.test:
        test = rows[len(dev):]
        assert all(datetime.fromisoformat(r.get("corrected_at", r["t"])) < cutoff for r in dev)
        scores = predictions(dev, test)
        final = {k: scores[k][choices[k]] for k in GRID}
        final["app"] = expit(np.array([-4.881+5.524*r["x"][4]+.129*r["x"][2] for r in test]))
        report("fresh test", test, final)
        print("winner vs app, fresh Brier difference CI", metrics(test, final[winner], final["app"])[-2:])
        # Exploratory diagnostics only. Never use these outcomes to choose settings.
        known_words = {r["w"] for r in dev}
        known_users = {r["u"] for r in dev}
        y = np.array([r["y"] for r in test])
        delta = (final[winner]-y)**2 - (final["app"]-y)**2
        users = np.array([r["u"] for r in test], dtype=object)
        by_user = [delta[users == u].mean() for u in set(users)]
        omitted = [delta[users != u].mean() for u in set(users)]
        print("learners favouring winner", sum(d < 0 for d in by_user),
              "equal learner weight delta", round(float(np.mean(by_user)), 4),
              "omit one learner delta range", np.round([min(omitted), max(omitted)], 4))
        for key, known in [("w", known_words), ("u", known_users)]:
            old = np.array([r[key] in known for r in test])
            for group in [old, ~old]:
                if group.any():
                    print(key, "seen" if group is old else "unseen", int(group.sum()),
                          "mean delta", round(float(delta[group].mean()), 4))
        print("largest test learner count", max(sum(r["u"] == u for r in test) for u in {r["u"] for r in test}))
        print("new learners", len({r["u"] for r in test}-{r["u"] for r in dev}),
              "unseen words", len({r["w"] for r in test}-{r["w"] for r in dev}))


if __name__ == "__main__":
    main()
