# Installing DSpatch and working on another machine

*Status: releases publish the Debian package for Linux x64; see [what has been shown](#what-has-been-shown). No current release has a Windows installer, and from v0.1.4 none has a Windows host package: on Windows, DSpatch is run from the repository, and a Windows machine cannot be connected to over SSH from a released client.*

## For a person using DSpatch

**Ubuntu or Debian x64:**

```bash
sudo apt install ./dspatch_VERSION_amd64.deb
```

**Windows x64:** run `DSpatch-Setup-VERSION.exe`. It installs for your user and needs no administrator rights. The installer is not signed yet, so Windows warns about it.

Start DSpatch from the menu. To work on this computer, choose an agent and open a project. The Linux installer includes the standalone host and its own Node runtime. DSpatch finds a running host or starts one on authenticated loopback. Closing the window disconnects without stopping started work; reopening follows the same host and history. No login-time service is installed.

**To work on another machine,** choose **Remote Session**, give `user@machine` or an alias from your SSH config, and press **Connect**. DSpatch uses your own `ssh`, with your config, agent and keys. It asks when ssh needs an answer: a new machine's fingerprint, or a password. For a Windows machine as the host, from OpenSSH Server and the firewall to key sign-in and the first Connect, see **Help → Connect to a Windows Host over SSH…** in DSpatch, or the same guide in [app/src/renderer/help/remote-windows-host.md](../app/src/renderer/help/remote-windows-host.md) (DSP-212). The guide opens on three steps (DSP-215), with manual setup, other ways and troubleshooting in views of their own. Two scripts do that setup (DSP-214): `dspatch-prepare-linux-client.sh` on the Linux computer finds or creates your SSH key and prints one ready command for Windows, which downloads this release's Windows script, checks its SHA-256 and runs it; `dspatch-prepare-windows-host.ps1`, run in PowerShell as administrator, installs OpenSSH Server, adds a firewall rule for your client only, places the public key and starts sshd, after showing its plan (`-DryRun` shows only the plan). Both come with the client under `resources/bundled/remote-setup/` (on Linux `/opt/DSpatch/resources/bundled/remote-setup/`), can be saved from that Help window, and are published with each release from 1.0.2 and listed in its `SHA256SUMS`. On that machine it installs a host if none is there, starts it, and opens the tunnel; there is nothing to copy and no terminal to keep open. **Leave** closes this computer's connection. The host goes on, and so does work started there.

**Starting locally and continuing from elsewhere.** A computer holds one work context per user, however it is reached. If you have used DSpatch on a computer, connecting to the same account over SSH finds the same projects, conversations, reviews, review decisions, loop runs and provider logins. Nothing has to be moved.

One host works on that context at a time, so the handover is always clear:

- **DSpatch left open on that computer, idle or working.** A connecting client attaches to the same standalone host. The last client is told it was replaced; the work is neither interrupted nor sent again. **Use here** brings the connection back to the local client.
- **Both clients closed.** Work already started continues on the host. Reopening locally or connecting over SSH recovers its current state and saved history.
- **End host.** This explicit action is refused while work is running. When idle, it ends the host and the local window starts a fresh standalone host. Stop work and closing a window are separate actions. The window's line reads *On this computer* while it is attached to this computer's host.
- **Restart host.** The same action under the name it deserves when the host is another build than the window: after an update, the host the closed windows left running is still the old version, the line reads *Restart needed to finish updating*, and the restart ends it once nothing runs in it and starts the installed build's host. A host of the same version from other sources, as in development, reads *The host is another build*. Which commit and build each side is stays in the line's detail and the log.

Only the client attached at that moment works on the host. Another client that connects replaces it, and the replaced one says so. Reopening a saved conversation is not the same as attaching to running work: reopening reads what is saved, and nothing is ever resent.

**An installed host that is not running.** Connect starts an installed host with the same protocol and contract as the client. An exact build match takes precedence; otherwise a compatible installation of the same application version is preferred, with a stable host-id ordering between remaining candidates. Its build is shown while starting. With no compatible installation, the client deploys the verified host archive included in the Linux installation; fetching a package is a fallback. An explicit choice to replace a running host uses the client's build, not a fallback to the host just stopped. An older desktop-owned host must still hand over safely; an upgrade never kills it silently.

**After an upgrade.** A host from an earlier version kept its data in `~/.local/share/dspatch-host` (Windows: `%LOCALAPPDATA%\dspatch-host`). The first host that starts on that computer brings that data in, after backing up both sides under `backups/` in the data folder. Nothing is overwritten and the old folder stays as it was. If a record exists in both places with different content, both are kept and you are told: a conversation then appears twice, the second one ending in `from-older-host`. If an earlier version saved a manual tunnel that no longer answers, DSpatch says so at the start and offers **Connect over SSH**; nothing is lost.

If an alias is refused, the message shows the user, host and port that ssh actually resolved. `ssh -G <alias>` shows the same in a terminal.

**Providers** are set up where the work runs, from the start page:

- Choose **Claude** or **Copilot** in the agent list. If it needs preparing, a small **Get started** dialog opens: **Continue** fetches what is needed on the machine where the work runs and goes on to the vendor's own sign-in page, in the browser on the computer in front of you. A one-time code is shown in the dialog. A valid login on that machine is reused, and with everything ready no dialog opens. Your draft stays, and nothing is sent for you.
- If support turns out incomplete, the failure says so once, with **Repair**. Repair fetches support again on that machine and keeps sign-in, conversations and settings.

A login that already exists on the machine is used. DSpatch offers no API-key or other billed route, and never moves to one by itself.

### Copilot hooks at work

Copilot's hooks in `~/.copilot/hooks` run on the machine where the work runs: your own for local work, the remote machine over SSH. Installing or updating DSpatch does not touch them. To refuse Copilot work on a machine where no such hook is found, create an empty file `copilot-hooks-required` in DSpatch's data folder there: `~/.config/DSpatch/` on Linux, `%APPDATA%\DSpatch\` on Windows, for local and remote work alike. It takes effect at the next session, with no restart of the host. What they do and do not cover is in the [content-exclusion contract](DSPATCH_CONTENT_EXCLUSION_CONTRACT.md#6-tool-hooks-on-dspatchs-path-1-november-2026-dsp-154).

### The machine's load during a loop run (DSP-173)

While a loop run goes on, the host reads how hard the machine is pressed, on Linux only so far: memory and disk stall (`/proc/pressure`), available memory, swap traffic and, without stall figures, the load per CPU. Busy CPUs and swap that is merely in use do not count as pressure. It says the machine's health, GREEN, YELLOW, RED or UNKNOWN, in the run's journal when the run starts and each time the health changes, and on each step's start. A signal it cannot read is unknown, never GREEN: GREEN needs every signal, and a reading with no pressure but a signal missing is UNKNOWN, naming what was not read. Without PSI, where a disk stall cannot be seen, the health is therefore never GREEN. On Windows everything is unknown and nothing changes.

- **`observe`**, the default, only records.
- **`enforce`** also acts on DSpatch's own work. Under sustained YELLOW a new step waits 5 s. Under sustained RED a new step waits for the pressure to ease, ended at once by Stop. After 5 minutes the run pauses for you and does not go on by itself. Continue checks the machine again: the step starts if the pressure has eased, and is held again, said so in the journal, if it has not. Continue does not lift the protection; Stop ends the run. Also under RED, DSpatch takes no snapshot of the folders at the agents' shell commands. Such a command is then recorded as not observed, never as unchanged or verified.
- **`off`** reads nothing.

Enforce does not stop all of DSpatch's heavy work under RED. What remains:

- A step already running is not held. If RED begins during a step, the step goes on and its end snapshot of the folders is still taken, as is each step's snapshot before it starts: the step's outcome cannot be checked without them.
- Review jobs, the chat's own snapshots and other host work are not governed.
- Commands a provider already runs with its own shell tool are not paused, slowed or ended, and can go on loading the machine. Set the mode with `DSPATCH_RESOURCE_GOVERNOR=off|observe|enforce` when the host starts, or with `{"mode": "enforce"}` in a file `resource-governor.json` in DSpatch's data folder; the environment wins. The same file can change the timings and thresholds (`sampleEveryMs`, `escalateAfterMs`, `recoverAfterMs`, `yellowPauseMs`, `maxWaitMs`, `thresholds.yellow.*`, `thresholds.red.*`, as named in `app/src/main/resource-governor.ts`). A value it does not understand is ignored and named in the host's log.

## How it fits together

- **Client.** Electron with the built app and its production dependencies. No `asar`: provider runtimes must be real files. `resources/bundled/` holds the loops, their graphs and roles, the pinned provider lists and `host-manifest.json`. It is read-only and replaced by an update; a person's own loops are in their projects and are not touched.
- **Host package.** `dspatch-host-<version>-<commit>-<platform>-x64.tar.gz`: a fixed Node runtime (`HOST_NODE_VERSION` in `app/scripts/build-host-package.mjs`, checked against Node's `SHASUMS256.txt`), the built host, production dependencies for that platform and the same bundled folder. No Electron and no window system.
- **Which package.** The client carries `host-manifest.json` and the Linux host archive for its own commit. SSH deployment checks `DSPATCH_HOST_PACKAGES`, the installed `bundled/host-packages/`, the user's package cache and then the matching GitHub release; a package is used only if its SHA-256 matches. The client sends it over SSH, so the remote machine never needs GitHub: to a Linux machine on the standard input of `cat`, to a Windows machine with OpenSSH's `sftp` on the same connection, config and sign-in (DSP-211), into a file of that attempt's own under `incoming`, checked against the SHA-256 before it is unpacked beside the versions and renamed. Local startup extracts the verified bundled archive under `<userData>/host-installations/` and starts its own Node runtime.
- **On the machine.** Versions in `${XDG_DATA_HOME:-~/.local/share}/dspatch/host/versions/<version>-<commit>/` (Windows: `%LOCALAPPDATA%\DSpatch\host\versions\`), unpacked beside the others and renamed when whole. Data is in the application's own folder (`${XDG_CONFIG_HOME:-~/.config}/DSpatch`, Windows: `%APPDATA%\DSpatch`), the same for local and remote use. A host claims that folder in `host-claim.json` before reading it, and a second host is refused. A running host records its port and build in `host-running.json`, readable by that user; the port is chosen by the system, and the token stays in the host's own file and reaches the client on the SSH channel, into memory only.
- **Another version running.** The person is asked: replacing stops work there, with an unknown outcome. If the two can work together, *No* keeps using it. Old version folders stay.
- **SSH.** The system's OpenSSH, with `StrictHostKeyChecking=ask`: an unknown key is asked about with its fingerprint, and a changed key is refused by ssh. On Linux one master connection carries everything. Windows' ssh has no multiplexing, so each step is its own connection. A password stays in memory for that session's reconnects and is never written. *Cancel* while connecting stops the connect and ends its own ssh and sftp processes; the window says so.
- **A provider's support.** See [what is installed where](#what-is-installed-where).
- **Consent.** Continuing in the Claude dialog, which shows the consent once, writes `claude-consent.json` in that machine's data. It stands where `DSPATCH_CLAUDE_AUTHORIZATION` stood, which still works.

## Building

From `app/`, after `npm ci`:

```bash
npm run package:host -- --platform linux
```

```bash
node scripts/build-host-package.mjs --platform win32
```

```bash
npm run package:client -- --linux deb --x64
```

The host packages come first, because the client carries their manifest. Everything lands in `app/release/`. Build from a clean commit: the manifest binds packages to it. A Windows installer needs Windows or Wine, and Windows dependencies: on Linux, build it from a copy of `app/` after `npm ci --os=win32 --cpu=x64 --ignore-scripts`, or it carries the Linux Copilot runtime; `.github/workflows/package.yml` builds everything from one commit by hand and publishes nothing.

**A release.** Commit the version, build everything from that commit, run `node scripts/stage-release.mjs`, which gathers the files and `SHA256SUMS` into `release/stage-v<version>` and refuses anything else, and try it with `node scripts/trial-package/release.mjs --stage`. Publish that folder under the tag `v<version>`, with `--prerelease` for a test build. The client asks for exactly its own tag, never `latest`. Then `release.mjs --published` tries the real release.

**Building on GitHub.** The `package` workflow keeps artifacts when started manually with `publish` unchecked, including a Windows installer build. Checking `publish` instead builds and publishes the Linux release from the selected commit, using the version in `app/package.json`; it requires matching release notes and refuses an existing version tag. The version tag is created only after the packaging and staging checks pass. Pushing a `v*` tag builds the Linux standalone host package and the `.deb` from the tagged commit (the Windows host package and the Windows installer only on a manual run), checks the package version against the tag, stages those artifacts with `SHA256SUMS` using `stage-release.mjs --linux-only`, and publishes them with `docs/releases/<tag>.md` as release notes. Linux publication does not depend on the manual Windows installer job. Tags containing a hyphen are published as prereleases. Only the publication job receives write permission. Build success does not replace the packaged or manual trials above; release notes state outstanding verification.

The `linux-verify` workflow is started by hand. Under the [verification policy](../AGENTS.md#verification-policy) it is an extra run, started when Niclas asks for it or a release step needs it, not after every push. It runs the Linux checks of a release candidate on the same runners: the fast, host, review, chat, presentation and provider test groups, and the zoom trial in real Xvfb windows (`node scripts/zoom-trial.mjs`). Started with `published`, it instead tries the published release of the checked-out version in clean containers (`release.mjs --published`) and an upgrade to it from the previous release (`node scripts/trial-package/upgrade.mjs --from v<previous>`), which installs that release, uses it, installs this one over it, meets the host the closed window left running, ends it, and checks that the conversation, the choices and a loop of the person's own are still there.

**Before a release exists,** put the host package in the client's data, which needs no rebuild:

```bash
mkdir -p ~/.config/DSpatch/host-packages && cp dspatch-host-*.tar.gz ~/.config/DSpatch/host-packages/
```

## Packaged trial

`scripts/trial-package/setup.mjs` is the setup trial (DSP-155): the real .deb and host package, the real SDK and programs fetched from npm, and a local stand-in behind every Anthropic, GitHub and Cursor name, so no model or account is reached.

```bash
docker build -t dspatch-trial -f scripts/trial-package/Dockerfile scripts/trial-package
```

```bash
node scripts/trial-package/run.mjs
```

The real .deb and host package on two clean Ubuntu containers without Node, a real sshd and a real window on Xvfb, with a SIMULATED provider on the host. Nothing of the machine it runs on is touched. Evidence lands in `app/release/trial/`.

<a id="what-has-been-shown"></a>

Hooks over ssh on the packaged host: `node scripts/trial-package/hooks.mjs`, after `npm run package:host -- --platform linux` and the same image.

## What is installed where

| Part | Comes with | Where it lives |
| --- | --- | --- |
| `@github/copilot-sdk` and its platform package, which holds the Copilot runtime for sessions | the app and the host package (MIT) | inside the installation |
| `@anthropic-ai/claude-agent-sdk`, its `claude` program in the platform package, and what the lockfile pins beside it, among them zod and `@modelcontextprotocol/sdk` | fetched on request | `<data>/provider-support/claude` |
| `@github/copilot` with its `copilot` program, used to sign in | fetched on request, only when Copilot is not signed in | `<data>/provider-support/copilot` |

`<data>` is `~/.config/DSpatch` on Linux and `%APPDATA%\DSpatch` on Windows. The versions are those in `claude-support/` and `copilot-support/`; each download is checked against the lockfile's integrity, so that machine must reach the npm registry. Before fetched support is put in place, the program starts and, for Claude, the SDK and zod load and a tool server is built from where the files stand. Node and npm are not involved beyond the runtime the product carries.

On a remote Linux host with no keychain, Copilot's own `copilot login` signs in but cannot keep the token when it is not run in a terminal, and DSpatch says so. It does not switch on plain-text storage for you. Claude's program keeps its login in `~/.claude`.

Logins are the vendors' own and stay outside these folders, in `~/.claude` and in the Copilot runtime's store, so repairing support does not touch them. Claude Desktop is a separate application with its own installation. DSpatch does not use it. What DSpatch installs is its own copy of the Agent SDK and the Claude Code program, and it reuses a login only if that copy reports one on that machine.

### Why support is fetched, and what the terms say

Read on 1 November 2026. This is a record of sources, not legal advice, and the distribution strategy has not changed.

- *Copilot CLI.* The package's `LICENSE.md` allows redistributing unmodified copies as part of an application with material functionality of its own, on conditions. An earlier version of this page implied otherwise.
- *Claude.* The SDK's `LICENSE.md` reserves all rights and refers to Anthropic's [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) page. That page allows preinstalling or running Claude Code in a product under the Commercial Terms and conditions: the program unmodified, with no authentication method removed, and each end user authenticating with their own credentials. The [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) puts the SDK under the Commercial Terms.
- *Open question, for a decision before public release.* Both pages say third-party developers may not offer claude.ai login in their products unless approved, and should use API keys. The first page also says this does not prevent an end user from signing in to the unmodified Claude Code program with their own subscription. Whether DSpatch's use, running that program through the SDK for a person's own account, needs Anthropic's approval is not settled by the text. The same page's rule against removing an authentication method also bears on DSpatch offering no API-key route.

## What has been shown

The packaged trial's table is in [DSP-153](../backlog/tasks/dsp-153%20-%20Install-DSpatch-and-connect-to-another-machine-over-SSH.md). Agent runs use a simulated provider and containers; they do not show what a real provider does, nor how the .deb behaves under Ubuntu's AppArmor on a real desktop. What each release had run on Linux before and after publication is in its notes under `docs/releases/`.

## Windows, to be tried on a Windows machine

1. Run the installer without administrator rights: Start menu entry, start, uninstall.
2. Open a local project; check that the loops are offered and Copilot's runtime starts.
3. Connect to a Linux machine with a key, then with a password: fingerprint question, status line, tunnel. Windows' `ssh` must support `SSH_ASKPASS` through a `.cmd`, and older versions lack `SSH_ASKPASS_REQUIRE`; this is the first thing to look at if no question appears.
4. Cut the connection during a turn (stop `ssh.exe`): it comes back, and nothing is sent twice.
5. Connect from Linux to a Windows machine with the OpenSSH server. On 15 November 2026 (DSP-211) the first such Connect, from a Linux client to a Windows 11 machine, stopped at *Installing host 0 %*: the package went to Windows PowerShell 5.1 on its standard input, which took 4 096 bytes at once and then almost nothing (a few hundred bytes a minute); `find` through the same sshd and cmd.exe took 3 MB at once. Why PowerShell reads so slowly is not established. The package now goes over SFTP: the 107 MB Windows host package was sent from that Linux client to that Windows machine with DSpatch's own connection code in about 4 seconds and arrived whole (size and SHA-256 checked there). Not yet shown: the install, the start and the tunnel to a host on Windows in an ordinary Connect, and that the host survives the end of the SSH connection.
6. Install fails or stops halfway: check `%LOCALAPPDATA%\DSpatch\host\versions` holds no half version.
7. Sign in to Copilot and Claude there with `claude`'s and `copilot`'s Windows programs.
