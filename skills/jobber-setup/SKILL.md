---
name: jobber-setup
description: Give the owner the terminal command to install Jobber, resume setup or change connections on the computer that will run it.
---

# Jobber setup

Give the owner **one command** to run in a private terminal on the computer they’ll keep running. Ask only if the intended computer, operating system or existing copy is unclear. On Windows, point the owner to [WSL2 setup](https://learn.microsoft.com/en-us/windows/wsl/install) first. Jobber commands run in the Linux terminal.

- **Returning** — Use the last setup command printed, or `jobber setup` if enabled. Keep the same installation and private home. To finish a saved connection while Jobber runs, approve the live check and choose its name. To add an app, decline the live check and choose **Review or change settings → Change connections**.
- **Existing checkout** — Run `bash setup.sh` at its root. For an older copy without that file, follow its README. Preserve its revision and edits.
- **New installation** — Read **Installation** in the preview’s root README or [on GitHub](https://github.com/agent-data/jobber/tree/codex/apt584-preview#get-started). Confirm that the requested version includes `install.sh` and `setup.sh`. Copy the single curl line exactly, including the pipe to Bash. Mention prerequisites and link to the script for inspection. If you can’t verify the version, explain the gap.

For a new installation, tell the owner to expect **Install Jobber** and check **Application**, **Personal data** and **Command** before choosing **Install**. The wizard starts with model access and handles each chosen app. If no prompt appears, check the download and terminal before assuming installation succeeded. The owner runs the wizard and enters secrets privately in the terminal or provider app. Tell them to keep the printed setup and chat resume commands private. Do not run the installer, register an assistant or ask for terminal output. Stop after the handoff. Helping with setup grants no caller or update access.
