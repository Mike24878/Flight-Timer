# Lesson 09 solutions

Run from this folder. Needs `onnx`, `onnxruntime` (and `torch` for export / comparison).

| exercise | file / command | run here? |
|---|---|---|
| 1 | read `out/dest.json` | – |
| 2 | `python3 export_onnx.py` then `python3 check_contract.py out/ --torch-model ../../06-first-neural-network/solutions/out/geo.pt` | yes: three models, all passed |
| 3 | `python3 break_json.py out/ [--torch-model ...]` | yes |
| 4 | `python3 latency.py out/` | yes |
| 5 | `python3 fold_temperature.py <geo.pt> 0.772 out/geo_T.pt`, then export and `../../08-evaluation/solutions/evaluate.py --model out/geo_T.pt` | yes |
| 6 | by hand in the app | no (the app's model runtime is on another branch) |
| 7 | stretch | no |
