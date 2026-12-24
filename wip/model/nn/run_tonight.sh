#!/usr/bin/env bash
# One command for an unattended overnight training run (Linux or WSL2; see SETUP_WINDOWS.md).
#   bash wip/model/nn/run_tonight.sh            # destination model, then landing-time model
#   DEST_HOURS=7 ETA_HOURS=2 bash wip/model/nn/run_tonight.sh
#   SMOKE=1 bash wip/model/nn/run_tonight.sh   # 10-minute test that everything runs (do this first)
# Re-running continues where it stopped (finished experiments are skipped).
grep -q $'\r' "${BASH_SOURCE[0]}" && { echo "This script has Windows line endings. Clone the repository inside Ubuntu (SETUP_WINDOWS.md), or run: sed -i 's/\r\$//' wip/model/nn/*.sh"; exit 1; } #
set -uo pipefail
NN="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; REPO="$(cd "$NN/../../.." && pwd)"
VENV="${VENV:-$REPO/.venv-train}"; LOG="$NN/cache/tonight.log"; REPORT="$NN/cache/tonight_report.md"
DEST_HOURS="${DEST_HOURS:-7}"; ETA_HOURS="${ETA_HOURS:-2}"
EXTRA=""; [ "${SMOKE:-0}" = 1 ] && EXTRA="--smoke"   # SMOKE=1: a few-minute plumbing test with tiny data
mkdir -p "$NN/cache"
say(){ echo "[$(date '+%H:%M:%S')] $*" | tee -a "$LOG"; }
if command -v flock >/dev/null; then exec 9>"$NN/cache/.lock"; flock -n 9 || { echo "A training run is already going (another window?). Stopping this one."; exit 1; }; fi
trap 'say "Stopped. Run the same command again to continue."; exit 130' INT TERM HUP
export PYTHONUNBUFFERED=1

# 0. Enough disk? (packages + CUDA take about 8 GB the first time)
NEED=3; [ -z "${PY:-}" ] && [ ! -f "$VENV/.installed" ] && NEED=12
for d in "$REPO" /mnt/c; do   # /mnt/c: the Windows drive that WSL's virtual disk grows on
  [ -d "$d" ] || continue
  FREE=$(df -Pk "$d" | awk 'NR==2{print int($4/1048576)}')
  [ "${FREE:-0}" -ge "${MIN_FREE_GB:-$NEED}" ] || { say "Only ${FREE} GB free on $d; need ${MIN_FREE_GB:-$NEED} GB. Free some space and run again."; exit 1; }
done

# 1. Python packages (once; an interrupted install is finished on the next run)
if [ -n "${PY:-}" ]; then :   # PY=/path/to/python: use an existing Python with the packages
else
  if command -v nvidia-smi >/dev/null && nvidia-smi >/dev/null 2>&1; then JAX='jax[cuda12]==0.12.1'; else JAX='jax==0.12.1'; fi
  PKGS="$JAX optax==0.2.9 numpy==2.5.5 pandas==3.1.2 onnx==1.23.2 onnxruntime==1.29.0"
  if [ "$(cat "$VENV/.installed" 2>/dev/null)" != "$PKGS" ]; then
    say "Creating $VENV and installing packages (first run only; several GB with a GPU)"
    python3 -m venv "$VENV" || { say "python3-venv missing: sudo apt install -y python3-venv"; exit 1; }
    "$VENV/bin/python" -m pip install -q --upgrade pip
    "$VENV/bin/python" -m pip install -q $PKGS || { say "pip install failed (network? disk?). Run the same command again."; exit 1; }
    echo "$PKGS" > "$VENV/.installed"
  fi
fi
PY="${PY:-$VENV/bin/python}"

# 2. Which device will JAX use? (runs one small calculation, so a broken CUDA setup shows now)
export XLA_PYTHON_CLIENT_PREALLOCATE=false   # take GPU memory as needed (6 GB laptop GPU)
DEV=$("$PY" -c "import jax, jax.numpy as jnp; d=jax.devices()[0]; x=jnp.ones((256,256)); jax.jit(lambda a: a@a)(x).block_until_ready(); print(d.platform, getattr(d,'device_kind',''))" 2>"$NN/cache/device_check.log")
[ -n "$DEV" ] || { say "JAX does not work:"; tail -5 "$NN/cache/device_check.log" | tee -a "$LOG"; say "Delete $VENV and run again."; exit 1; }
say "JAX device: $DEV"
case "$DEV" in gpu*|cuda*) ;; *)
  say "WARNING: no GPU found, running on CPU (much slower). Check nvidia-smi; see SETUP_WINDOWS.md."
  [ -n "$EXTRA" ] || [ "${ALLOW_CPU:-0}" = 1 ] || { say "Not starting the real run without the GPU. To run on the CPU anyway: ALLOW_CPU=1 bash wip/model/nn/run_tonight.sh"; exit 1; };;
esac

cd "$NN"
ID=$("$PY" prep.py --id) || { say "Cannot read the data files (incomplete clone?)"; exit 1; }
# A finished stage leaves a mark until both are done, so that running again after a crash does not redo it.
KIND=real; [ -n "$EXTRA" ] && KIND=smoke; MARK="$NN/cache/night_$KIND"
[ "${FRESH:-0}" = 1 ] && rm -f "$MARK"_*
done_already(){ [ "$(cat "$1" 2>/dev/null)" = "$2" ]; }
filtered(){ grep --line-buffered -v "UserWarning\|^WARNING" | tee -a "$LOG"; }
# 3. Destination model ("which airport"); tried twice, the second try continues where the first stopped
D=0; E=0; X=0
if done_already "${MARK}_dest" "$ID $DEST_HOURS"; then say "Destination model: already trained before the interruption (FRESH=1 to redo)"
else
  say "Destination model: up to ${DEST_HOURS} h"
  for try in 1 2; do
    "$PY" auto_dest.py --budget_hours "$DEST_HOURS" --final --no_prior $EXTRA 2>&1 | filtered
    D=${PIPESTATUS[0]}; say "Destination model finished (exit $D)"
    [ "$D" = 0 ] && break; [ "$try" = 1 ] && { say "Trying once more in a minute"; sleep 60; }
  done
  if [ "$D" = 0 ]; then
    RD=$("$PY" rundirs.py $EXTRA)   # newest finished run of the same kind (test or real)
    say "Exporting the destination model for the browser"
    "$PY" export_onnx2.py --cfg "$RD/config.json" --out "$RD/export" 2>&1 | filtered; X=${PIPESTATUS[0]}
    [ "$X" = 0 ] && echo "$ID $DEST_HOURS" > "${MARK}_dest" || say "Export FAILED (exit $X)"
  fi
fi
# 4. Landing-time model ("how many minutes")
if done_already "${MARK}_eta" "$ID $ETA_HOURS"; then say "Landing-time model: already trained before the interruption"
else
  say "Landing-time model: up to ${ETA_HOURS} h"
  RETRY=""
  for try in 1 2; do
    "$PY" auto_eta.py --budget_hours "$ETA_HOURS" --final $EXTRA $RETRY 2>&1 | filtered
    E=${PIPESTATUS[0]}; say "Landing-time model finished (exit $E)"
    [ "$E" = 0 ] && break; RETRY="--batch 512"; [ "$try" = 1 ] && { say "Trying once more in a minute"; sleep 60; }
  done
  [ "$E" = 0 ] && echo "$ID $ETA_HOURS" > "${MARK}_eta"
fi

# 5. Compare with the models in the app, and pack the new ones into one small file
CMP=""; C=0
if [ -z "$EXTRA" ]; then say "Comparing with the models in the app"; rm -f "$NN/cache/models_to_send.zip"
  CMP=$("$PY" ship_models.py --pack 2>&1); C=$?; echo "$CMP" | tee -a "$LOG"
else   # test run: check the comparison step works too (nothing is packed)
  RD=$("$PY" rundirs.py --smoke); RE=$(ls -td "$NN"/cache/runs_eta/smoke_*/ 2>/dev/null | head -1)
  "$PY" ship_models.py --dest_dir "$RD/export" --eta_dir "${RE}export" --step 50 >"$NN/cache/compare_test.log" 2>&1; C=$?
  [ "$C" = 0 ] || tail -15 "$NN/cache/compare_test.log" | tee -a "$LOG"
  say "Comparison step test (exit $C)"
fi

# 6. One report to send back
{
  echo "# Tonight's training report"; echo; [ -n "$EXTRA" ] && { echo "**TEST RUN (SMOKE=1): tiny data, the scores mean nothing.**"; echo; }; echo "- Device: $DEV"; echo "- Finished: $(date)"; echo "- Exit codes: destination $D, landing-time $E, export $X, comparison $C"; echo
  [ -n "$CMP" ] && { echo "## New models against the app"; echo; echo "$CMP"; echo; }
  PAT='2*'; [ -n "$EXTRA" ] && PAT='smoke_*'
  for d in runs runs_eta; do r=$(ls -td "$NN/cache/$d"/$PAT/ 2>/dev/null | head -1); [ -n "$r" ] || continue
    echo "## $d: $(basename "$r")"; for f in "$r"*.md; do [ -f "$f" ] && cat "$f"; echo; done; done
  echo "## Last 40 log lines"; echo '```'; tail -40 "$LOG"; echo '```'
} > "$REPORT"
say "Report: $REPORT"
cat "$REPORT"
[ -z "$EXTRA" ] && [ -f "$NN/cache/models_to_send.zip" ] && say "Send this file back: $NN/cache/models_to_send.zip"
if [ "$D$E$X$C" = 0000 ]; then rm -f "$MARK"_*; say "All done."; exit 0; fi
say "Something FAILED (see above). Run the same command again to retry only what is missing."
exit 1
