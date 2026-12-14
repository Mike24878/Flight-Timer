"""Exercise 1: top-k accuracy by hand, tested on a small example."""
import numpy as np


def topk_acc(P, y, k):
    top = np.argsort(-P, axis=1)[:, :k]            # the k best classes per row
    hit = (top == y[:, None]).any(axis=1)           # y = -1 never matches
    return hit.mean()


P = np.array([[0.1, 0.6, 0.2, 0.1],    # best 1, then 2
              [0.5, 0.1, 0.1, 0.3],    # best 0, then 3
              [0.2, 0.2, 0.5, 0.1]])   # best 2, then a tie
y = np.array([2, 3, -1])
print("top-1", topk_acc(P, y, 1), "(expected 0: no row has its answer first)")
print("top-2", topk_acc(P, y, 2), "(expected 2/3: rows 0 and 1 have it second; row 2 is unseen)")
