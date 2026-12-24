# Training on a Windows laptop with an NVIDIA GPU (WSL2)

JAX uses NVIDIA GPUs only on Linux, so the run happens in WSL2 (Linux inside Windows). One-time setup: about 15 minutes.

## 1. Once: install WSL2 + Ubuntu
1. Update the NVIDIA driver in Windows (GeForce Experience / NVIDIA App, or nvidia.com). **Don't** install a driver inside Linux: WSL uses the Windows one.
2. Open **PowerShell as administrator** and run:
   ```powershell
   wsl --install -d Ubuntu-24.04
   ```
3. Restart when asked. Ubuntu opens and asks for a Linux user name and password (pick any).
4. In Ubuntu, check that the GPU is visible:
   ```bash
   nvidia-smi
   ```
   It should list the RTX 4050. If it says "command not found" or no GPU, update the Windows driver and run `wsl --update` in PowerShell.
5. Install the basics:
   ```bash
   sudo apt update && sudo apt install -y git python3-venv python3-pip
   ```

6. Check the memory WSL has: `free -g` should show at least 7 in "total". If it shows less, create the file
   `C:\Users\<your Windows name>\.wslconfig` with the two lines `[wsl2]` and `memory=10GB`, then run `wsl --shutdown` in PowerShell.

## 2. Once: get the code (inside Ubuntu)
```bash
git clone -b claude/nifty-keller-hq26xd https://github.com/mike24878/flight-timer.git ~/flight-timer
```
(Private repo: Git asks for your GitHub user name and a personal access token as the password. Use a fine-grained token
with read-only access to this one repository. Optional: `git config --global credential.helper store` stops `git pull` from asking
again, but it saves the token as plain text in `~/.git-credentials`.)
Keep the folder inside Ubuntu (`~/flight-timer`), not on the Windows drive (`/mnt/c/...`): it is much slower there and Windows Git
can give the scripts Windows line endings. You need about 15 GB free on `C:`.

## 3. Each night: run it
```bash
cd ~/flight-timer && git pull && bash wip/model/nn/run_tonight.sh
```
Before the first real night, do the test: `SMOKE=1 bash wip/model/nn/run_tonight.sh` (about 10 minutes plus the install). It should
end with `All done.` and show `JAX device: gpu`.
The first run installs Python packages into `~/flight-timer/.venv-train` (several GB with the CUDA libraries).
It prints whether it found the GPU; without one the real run stops at once. Watch for the line `Destination model: up to 7 h`, then leave it. Progress goes to `wip/model/nn/cache/tonight.log`; if the run stops
(sleep, power cut, crash, closed window), run the same command again and it continues where it stopped (finished steps are kept,
training resumes after the last finished epoch). `FRESH=1` in front starts the night's training over.

## Keep the laptop awake
- Plug it in. On battery the GPU is slow and the laptop may sleep.
- Settings → Windows Update → **Pause updates** for a week, so it does not restart during the night.
- Settings → System → Power: set "When plugged in, put my device to sleep after" to **Never**.
- Control Panel → Power Options → "Choose what closing the lid does" → When plugged in: **Do nothing** (if you close it).
- Keep the Ubuntu window open (minimised is fine).

## In the morning
The script prints a summary and writes `wip/model/nn/cache/tonight_report.md`. Send me that file's contents (or push the
results, see the end of the report) and I'll check the numbers and ship the models to the app.
