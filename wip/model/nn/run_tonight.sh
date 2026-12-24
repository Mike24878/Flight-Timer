#!/usr/bin/env bash
# One command for an unattended overnight training run (Linux or WSL2; see SETUP_WINDOWS.md).
#   bash wip/model/nn/run_tonight.sh            # destination model, then landing-time model
#   DEST_HOURS=7 ETA_HOURS=2 bash wip/model/nn/run_tonight.sh
#   SMOKE=1 bash wip/model/nn/run_tonight.sh   # 10-minute test that everything runs (do this first)
# Re-running continues where it stopped (finished experiments are skipped).
set -uo pipefail
NN="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; REPO="$(cd "$NN/../../.." && pwd)"
VENV="${VENV:-$REPO/.venv-train}"; LOG="$NN/cache/tonight.log"; REPORT="$NN/cache/tonight_report.md"
DEST_HOURS="${DEST_HOURS:-7}"; ETA_HOURS="${ETA_HOURS:-2}"
EXTRA=""; [ "${SMOKE:-0}" = 1 ] && EXTRA="--smoke"   # SMOKE=1: a few-minute plumbing test with tiny data
mkdir -p "$NN/cache"
say(){ echo "[$(date '+%H:%M:%S')] $*" | tee -a "$LOG"; }

# 1. Python packages (once)
if [ -n "${PY:-}" ]; then :   # PY=/path/to/python: use an existing Python with the packages
elif [ ! -x "$VENV/bin/python" ]; then
  say "Creating $VENV and installing packages (first run only, a few minutes)"
  python3 -m venv "$VENV" || { say "python3-venv missing: sudo apt install -y python3-venv"; exit 1; }
  "$VENV/bin/pip" install -q --upgrade pip
  if command -v nvidia-smi >/dev/null && nvidia-smi >/dev/null 2>&1; then JAX='jax[cuda12]==0.12.1'; else JAX='jax==0.12.1'; fi
  "$VENV/bin/pip" install -q "$JAX" optax==0.2.9 numpy pandas onnx==1.23.2 onnxruntime==1.29.0 || { say "pip install failed"; exit 1; }
fi
PY="${PY:-$VENV/bin/python}"

# 2. Which device will JAX use?
DEV=$("$PY" -c "import jax; d=jax.devices()[0]; print(d.platform, getattr(d,'device_kind',''))" 2>/dev/null)
say "JAX device: $DEV"
case "$DEV" in gpu*|cuda*) ;; *) say "WARNING: no GPU found, running on CPU (much slower). Check nvidia-smi; see SETUP_WINDOWS.md.";; esac
export XLA_PYTHON_CLIENT_PREALLOCATE=false   # take GPU memory as needed (6 GB laptop GPU)

cd "$NN"
# 3. Destination model ("which airport")
say "Destination model: up to ${DEST_HOURS} h"
"$PY" auto_dest.py --budget_hours "$DEST_HOURS" --final --no_prior $EXTRA 2>&1 | grep -v "UserWarning\|^WARNING" | tee -a "$LOG"
D=${PIPESTATUS[0]}; say "Destination model finished (exit $D)"
RD=$("$PY" rundirs.py $EXTRA)   # newest finished run of the same kind (test or real)
if [ -n "$RD" ] && [ -f "$RD/config.json" ]; then say "Exporting the destination model for the browser"
  "$PY" export_onnx2.py --cfg "$RD/config.json" --out "$RD/export" 2>&1 | grep -v "UserWarning\|^WARNING" | tail -3 | tee -a "$LOG"; fi
# 4. Landing-time model ("how many minutes")
say "Landing-time model: up to ${ETA_HOURS} h"
"$PY" auto_eta.py --budget_hours "$ETA_HOURS" --final $EXTRA 2>&1 | grep -v "UserWarning\|^WARNING" | tee -a "$LOG"
E=${PIPESTATUS[0]}; say "Landing-time model finished (exit $E)"

# 5. Compare with the models in the app, and pack the new ones into one small file
CMP=""; if [ -z "$EXTRA" ]; then say "Comparing with the models in the app"; CMP=$("$PY" ship_models.py --pack 2>&1); echo "$CMP" | tee -a "$LOG"; fi

# 6. One report to send back
{
  echo "# Tonight's training report"; echo; [ -n "$EXTRA" ] && { echo "**TEST RUN (SMOKE=1): tiny data, the scores mean nothing.**"; echo; }; echo "- Device: $DEV"; echo "- Finished: $(date)"; echo "- Exit codes: destination $D, landing-time $E"; echo
  [ -n "$CMP" ] && { echo "## New models against the app"; echo; echo "$CMP"; echo; }
  for d in runs runs_eta; do r=$(ls -td "$NN/cache/$d"/*/ 2>/dev/null | head -1); [ -n "$r" ] || continue
    echo "## $d: $(basename "$r")"; for f in "$r"*.md; do [ -f "$f" ] && cat "$f"; echo; done; done
  echo "## Last 40 log lines"; echo '```'; tail -40 "$LOG"; echo '```'
} > "$REPORT"
say "Report: $REPORT"
cat "$REPORT"
[ -z "$EXTRA" ] && [ -f "$NN/cache/models_to_send.zip" ] && say "Send this file back: $NN/cache/models_to_send.zip"
exit 0
