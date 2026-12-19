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

## 2. Once: get the code (inside Ubuntu)
```bash
git clone -b claude/nifty-keller-hq26xd https://github.com/mike24878/flight-timer.git ~/flight-timer
```
(Private repo: Git asks for your GitHub user name and a personal access token as the password.)

## 3. Each night: run it
```bash
cd ~/flight-timer && git pull && bash wip/model/nn/run_tonight.sh
```
The first run installs Python packages into `~/flight-timer/.venv-train` (a few minutes, ~3 GB with the CUDA libraries).
It prints whether it found the GPU. Then leave it. Progress goes to `wip/model/nn/cache/tonight.log`; if the run stops
(sleep, crash, closed window), run the same command again and it continues where it stopped.

## Keep the laptop awake
- Plug it in.
- Settings → System → Power: set "When plugged in, put my device to sleep after" to **Never**.
- Control Panel → Power Options → "Choose what closing the lid does" → When plugged in: **Do nothing** (if you close it).
- Keep the Ubuntu window open (minimised is fine).

## In the morning
The script prints a summary and writes `wip/model/nn/cache/tonight_report.md`. Send me that file's contents (or push the
results, see the end of the report) and I'll check the numbers and ship the models to the app.
