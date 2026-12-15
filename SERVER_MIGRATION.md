# Server migration guide

How to move the INES Data Playground to a new Linux server and deploy it there.

This guide is written for someone with admin (root/sudo) rights on the new server. It records what was
done to move from socsci4 to socsci5 (December 2026), but **it does not assume the new server looks like
socsci5**. Each server-side step starts by checking what the server has, and then tells you what to do
for that case. If a step doesn't apply to your server, skip it. Don't copy a command just because it
appears here.

Contents:

1. [How the app is deployed](#1-how-the-app-is-deployed)
2. [What changed in the code for the socsci5 migration](#2-what-changed-in-the-code-for-the-socsci5-migration)
3. [Survey the new server](#3-survey-the-new-server)
4. [Prepare the build machine](#4-prepare-the-build-machine)
5. [Code changes for a new hostname or path](#5-code-changes-for-a-new-hostname-or-path)
6. [Install a container engine on the server](#6-install-a-container-engine-on-the-server)
7. [Prepare the deploy folder on the server](#7-prepare-the-deploy-folder-on-the-server)
8. [First build and deploy](#8-first-build-and-deploy)
9. [Expose the app under /playground](#9-expose-the-app-under-playground)
10. [Survive reboots](#10-survive-reboots)
11. [Verify end to end](#11-verify-end-to-end)
12. [Routine deploys after the migration](#12-routine-deploys-after-the-migration)
13. [Troubleshooting](#13-troubleshooting)
14. [Appendix: what was done on socsci5](#appendix-what-was-done-on-socsci5)

---

## 1. How the app is deployed

```
browser ──https──▶ https://<host>/playground/ ──▶ host web server (Apache / nginx, owns ports 80/443 and TLS)
                                                    │  reverse proxy
                                                    ▼
                                            http://127.0.0.1:8085/ ──▶ container "ines-playground"
                                                                       (nginx:alpine serving the static
                                                                        React build + survey data)
```

- The app is a static site: a Vite/React build plus the survey files (`surveys_data/*.csv`,
  `surveys_meta/*.json`, `question_items/*.json`). There is no backend or database.
- The image is **built on a developer machine** (`ines-website/build.sh`), saved as a tar, copied to the
  server with `scp`, then loaded and started there (`ines-scripts/deploy.sh`). The server doesn't need
  git, Node.js or internet access to registries.
- The production build hard-codes its public URL. JS, CSS and data are loaded from
  `https://socsci5.tau.ac.il/playground/` (`PRODUCTION_BASE_URL` in `ines-website/vite.config.ts`).
  So the app only works when it is actually served at that URL. If the new server has another hostname
  or path, see [section 5](#5-code-changes-for-a-new-hostname-or-path).
- The container listens on port 80 inside. The host maps it to port **8085** (configurable).
- The main university site runs on the same host. The app is mounted under `/playground` by a
  reverse-proxy rule in the host web server.

## 2. What changed in the code for the socsci5 migration

| Area | Change | Files |
| --- | --- | --- |
| Hostname | `socsci4` → `socsci5` everywhere: app URL, links in the UI, data download URLs in the scripts | `ines-website/vite.config.ts`, `src/App.tsx`, `src/components/Plotter/Plotter.tsx`, `nginx.conf`, `ines-scripts/questionIndexParser.py`, `ines-scripts/upsert_question_instances.py`, `public/surveys_meta/*.json` (data links), `playground/…` |
| Windows-safe file names | Survey ids with `*` or `:` were renamed: `1987*`→`1987-panel`, `1988*`→`1988-panel`, `2019-04-01 00:00:00`→`2019-04`, `2019-09-01 00:00:00`→`2019-09`. The old Excel column names are kept in a `wxlColumn` field. | `src/assets/surveyOptions.json`, `public/question_items/`, `public/surveys_meta/`, `public/surveys_data/` (local), `ines-scripts/questionIndexParser.py` |
| Container engine | `build.sh` and `deploy.sh` moved from Docker to Podman. They now take `CONTAINER_ENGINE=podman` (default) or `docker`. Images are saved as `docker-archive`, which both engines can load. | `ines-website/build.sh`, `ines-scripts/deploy.sh` |
| Deploy script options | `deploy.sh` takes `SUDO` (set `SUDO=` for rootless), `HOST_PORT` (default 8085), `BIND_ADDR` (default `0.0.0.0`), and starts the container with `--restart=always`. | `ines-scripts/deploy.sh` |
| Build script checks | `build.sh` stops early if `public/surveys_data` is empty or the git tag already exists, and stops if the build or `scp` fails. It takes `SERVER`, `REMOTE_PATH` and `PLATFORM`. | `ines-website/build.sh` |
| Line endings | `deploy.sh` checked out on Windows had CRLF endings and failed on the server with `/bin/bash^M: bad interpreter`. `.gitattributes` now forces LF for `*.sh`. | `.gitattributes` |
| Local testing | The base URL can be overridden at build time (`--build-arg VITE_BASE_URL=/`) to get a self-contained image for local testing. The production build is unchanged. Unit and e2e tests run with podman via `ines-website/scripts/test-podman.sh`. | `vite.config.ts`, `Dockerfile`, `src/utils/files.ts`, `ines-website/README.md` |

## 3. Survey the new server

Run these on the new server and write down the answers. Later steps depend on them.

```bash
cat /etc/os-release                      # distro family: RHEL/CentOS/Rocky/Alma/Fedora, or Debian/Ubuntu, or other
uname -m                                 # CPU architecture: x86_64 or aarch64
command -v podman docker                 # which container engines are installed
podman --version; docker --version       # versions (if installed)
sudo ss -tlnp | grep -E ':(80|443|8085)\b'   # what listens on 80/443 (web server?) and whether 8085 is free
systemctl status httpd apache2 nginx --no-pager 2>/dev/null | grep -E 'Loaded|Active'
getenforce 2>/dev/null || echo "no SELinux"  # Enforcing / Permissive / Disabled
sudo firewall-cmd --state 2>/dev/null; sudo ufw status 2>/dev/null   # firewalld or ufw
df -h /var/lib/containers /var/lib/docker ~ 2>/dev/null   # disk space: each image tar is ~160 MB
```

Then check with the server's owners (IT / the main site's admins):

- **Hostname and URL.** Will the app keep living at `https://socsci5.tau.ac.il/playground/`? If not, which
  URL? ([section 5](#5-code-changes-for-a-new-hostname-or-path))
- **Who owns ports 80/443 and the TLS certificate?** On university hosts this is usually the main
  website's web server. You will add a proxy rule to it, not replace it.
- **How you reach the server.** Do you need a VPN? Is SSH on port 22 open from your network? (At TAU, scp
  needs the university VPN.)
- **Container policy.** Is rootful Podman/Docker allowed, or must containers run rootless under a service
  user?

## 4. Prepare the build machine

The image is built on your own machine. Any OS works if it can run Podman or Docker and bash.

1. **Clone the repo** and check out the branch you deploy from.
2. **Get the survey CSVs.** `ines-website/public/surveys_data/*.csv` are **not in git** (large and
   regenerated from source data), but they are baked into the image. Either:
   - copy the folder from the previous build machine, or
   - regenerate them with `ines-scripts/questionIndexParser.py`. This needs Python and
     `ines-scripts/raw_data/question_index_new.xlsx` (also not in git: copy it from the previous machine).
     The script downloads the Stata files from the INES website and writes the CSVs.

   Check that the file names match the ids in `src/assets/surveyOptions.json`. In particular,
   `1987-panel.csv`, `1988-panel.csv`, `2019-04.csv`, `2019-09.csv` (renamed, see section 2).
   The unit tests check this (`./scripts/test-podman.sh unit`).
3. **Install a container engine.** Podman (default) or Docker.
   - *Windows*: install Podman Desktop. It runs a WSL2 VM. If the VM won't start, enable the Virtual
     Machine Platform feature from an **admin** PowerShell, then reboot:
     `dism.exe /online /enable-feature /featurename:VirtualMachinePlatform /all /norestart`.
     Run the bash scripts from **Git Bash**.
   - *macOS*: Podman Desktop or Docker Desktop. On Apple Silicon, building for an x86_64 server needs
     `PLATFORM=linux/amd64` (see `uname -m` on the server).
   - *Linux*: your distro's `podman` or `docker` package.
   - To use Docker instead of Podman, run the scripts with `CONTAINER_ENGINE=docker`.
4. **Python** (only if you run `ines-scripts/*.py`). On Windows: `winget install Python.Python.3.12`.
5. **SSH access to the server with a key**, under a short alias that `build.sh` uses (`SERVER`, default
   `socsci`). In `~/.ssh/config`:

   ```
   Host socsci
       HostName <new server hostname>
       User <your user on the server>
       IdentityFile ~/.ssh/id_ed25519
   ```

   Create a key if you don't have one (`ssh-keygen -t ed25519`) and add the public key to
   `~/.ssh/authorized_keys` on the server. Use `ssh-copy-id socsci` on Linux/macOS. On Windows
   PowerShell:

   ```powershell
   type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh <user>@<host> "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
   ```

   Check with `ssh socsci 'echo ok'`. If it times out, you may need a VPN, or port 22 is blocked on your
   network.

## 5. Code changes for a new hostname or path

Skip this section if the app stays at `https://socsci5.tau.ac.il/playground/`.

Otherwise, search for the old hostname and path and update them (`git grep -n "socsci5.tau.ac.il"`):

- `ines-website/vite.config.ts`: `PRODUCTION_BASE_URL`. **Required**: this is where the built page loads
  its JS, CSS and data from. Keep the trailing slash.
- `ines-website/src/components/Plotter/Plotter.tsx`: `isProduction` compares the page URL to hide the
  multi-year view in production.
- `ines-website/nginx.conf`: `server_name`, and the `location /playground` block if the path changes. This
  only matters if requests reach the container with the path still on them (see section 9).
- `ines-website/src/App.tsx` and `public/surveys_meta/*.json`: links to the INES main website. Change them
  only if the main website moved too.
- `ines-scripts/*.py`, `playground/…`: data download URLs. Change them only if the main website moved.
- `ines-website/e2e/app.spec.ts` (`PRODUCTION_HOST`) and `src/utils/files.test.ts`: tests that mention
  the hostname.

If the path changes (not `/playground`), use the new path in the proxy rules in section 9 as well.

## 6. Install a container engine on the server

Use what the server already has if it works. Check `podman run --rm docker.io/library/hello-world` or
`sudo docker run --rm hello-world`. The server doesn't need registry access for deploys (images arrive as
tars), but a test pull is a quick health check.

If nothing is installed:

- **RHEL / CentOS Stream / Rocky / Alma / Fedora:** `sudo dnf install -y podman` (Podman is the
  distro's supported engine).
- **Debian / Ubuntu:** `sudo apt-get install -y podman`, or Docker Engine following Docker's
  instructions for your release.
- **Old or locked-down hosts** (e.g. CentOS 7, or no internet): you may have to install offline packages.
  The previous server needed Docker installed RPM by RPM; see "Deploy on server" in
  `ines-website/README.md` for that history. Prefer the distro's own Podman package if there is one.

Decide **rootful or rootless**:

- *Rootful* (what socsci5 uses): `deploy.sh` runs the engine with `sudo`. This is the simplest
  option, and the container can restart on boot with the engine's system service.
- *Rootless*: run as a dedicated service user with `SUDO= ./deploy.sh <version>`. Rootless podman
  can bind ports ≥ 1024 (8085 is fine). To survive reboots it needs lingering, see section 10.

If you use Docker, enable the daemon: `sudo systemctl enable --now docker`.

## 7. Prepare the deploy folder on the server

`deploy.sh` expects to run from a folder that contains `app-image-tars/`, and `build.sh` copies tars to
`~/app-image-tars` by default (`REMOTE_PATH`). With the defaults:

```bash
mkdir -p ~/app-image-tars
```

Copy `ines-scripts/deploy.sh` into the folder that holds `app-image-tars/` (with defaults, your home
directory), e.g. from the build machine: `scp ines-scripts/deploy.sh socsci:~/`. Then, on the server:

```bash
cd ~
file deploy.sh            # must NOT say "with CRLF line terminators"
sed -i 's/\r$//' deploy.sh    # only if it does (file copied from a Windows checkout made before .gitattributes)
chmod +x deploy.sh
```

## 8. First build and deploy

On the build machine, from `ines-website/` (Git Bash on Windows):

```bash
git tag --sort=-v:refname | head -3   # pick a version that doesn't exist yet
./build.sh v0.1.21                     # builds, saves app-image-tars/ines-website-app-v0.1.21.tar, tags, scp's it
```

`build.sh` creates a git tag. Push tags when you want them shared (`git push origin v0.1.21`).
If `scp` fails, copy the tar from `ines-website/app-image-tars/` by any other means, into the server's
`~/app-image-tars/`.

On the server, from the deploy folder:

```bash
./deploy.sh v0.1.21                                    # rootful podman, port 8085 on all interfaces
# or, if the reverse proxy runs on this same server (recommended, keeps 8085 private):
BIND_ADDR=127.0.0.1 ./deploy.sh v0.1.21
# Docker instead of Podman:      CONTAINER_ENGINE=docker ./deploy.sh v0.1.21
# Rootless podman:               SUDO= ./deploy.sh v0.1.21
# Port 8085 taken (section 3):   HOST_PORT=<free port> ./deploy.sh v0.1.21   (and use that port in section 9)
```

Check the container directly, before any proxy:

```bash
sudo podman ps                                    # (or docker / without sudo) ines-playground is Up
curl -sI http://127.0.0.1:8085/ | head -1         # HTTP/1.1 200 OK
curl -sI http://127.0.0.1:8085/surveys_data/2025.csv | head -1   # 200: the data is inside the image
sudo podman logs ines-playground | tail
```

If you open `http://<server>:8085/` in a browser, the page will try to load its files from the production
URL, not from the container. That's expected (section 1). Test through the real URL after section 9.

## 9. Expose the app under /playground

The proxy has to send `https://<host>/playground/…` to `http://127.0.0.1:8085/…`, with the
`/playground` prefix removed, and redirect `/playground` to `/playground/`. How you do this depends on
what serves ports 80/443 (section 3). **Only add the rule to the web server that already serves the
site's hostname.** Don't install a second web server next to it.

> Before editing, back up the file you change, and find where the hostname's virtual host is defined
> (Apache: `sudo httpd -S` or `sudo apache2ctl -S`; nginx: `sudo nginx -T | grep -n server_name`).
> Look for an existing playground rule first, e.g. `grep -ri playground /etc/httpd /etc/apache2 /etc/nginx 2>/dev/null`,
> and update it rather than adding a duplicate.

### 9a. Apache httpd

1. Make sure the proxy modules are loaded: `sudo httpd -M 2>/dev/null | grep -E 'proxy_module|proxy_http'`
   (Debian/Ubuntu: `sudo apache2ctl -M`).
   - RHEL family: they are loaded by default (`/etc/httpd/conf.modules.d/00-proxy.conf`).
   - Debian/Ubuntu: `sudo a2enmod proxy proxy_http`.
2. Add the rule. Where to put it:
   - RHEL family: a new file `/etc/httpd/conf.d/playground.conf`. Files there are included in the main
     server config, which virtual hosts inherit. If the HTTPS virtual host has its own `ProxyPass`
     rules or `RewriteRule`s that catch everything, put the lines inside that `<VirtualHost *:443>` instead.
   - Debian/Ubuntu: inside the site's `<VirtualHost *:443>` (and `*:80` if it serves content over HTTP)
     in `/etc/apache2/sites-available/…`, or in `/etc/apache2/conf-available/playground.conf` followed by
     `sudo a2enconf playground`.

   ```apache
   # INES Data Playground (container on port 8085)
   ProxyPass        /playground/ http://127.0.0.1:8085/
   ProxyPassReverse /playground/ http://127.0.0.1:8085/
   RedirectMatch    ^/playground$ /playground/
   ```

   If the site uses `RewriteRule`s that send everything to a CMS (e.g. WordPress), make sure `/playground/`
   isn't caught by them first. Test in step 4.
3. Check the config: `sudo apachectl configtest` (Debian: `sudo apache2ctl configtest`). It must say `Syntax OK`.
4. Reload, don't restart: `sudo systemctl reload httpd` (Debian: `apache2`).

### 9b. nginx (on the host)

Inside the `server { … }` block for the hostname (HTTPS):

```nginx
# INES Data Playground (container on port 8085)
location = /playground { return 301 /playground/; }
location /playground/ {
    proxy_pass http://127.0.0.1:8085/;   # the trailing slash strips the /playground prefix
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Then `sudo nginx -t` and `sudo systemctl reload nginx`.

### 9c. Nothing listens on 80/443

The app needs to be reachable at an HTTPS URL that matches `PRODUCTION_BASE_URL`, so you need something
that terminates TLS for that hostname. Talk to whoever owns the hostname and certificate first. Options:

- Install a web server (Apache or nginx from the distro), get a certificate for the hostname (your IT,
  or certbot), and apply 9a or 9b.
- If the app gets its own hostname with nothing else on it, you can still use a host web server with the
  rule above, or change `PRODUCTION_BASE_URL` to that hostname's root (section 5) and proxy `/` instead.

Don't map the container directly to port 80 as the "fix". It serves plain HTTP only, while the page loads
its files from the `https://` URL.

### 9d. SELinux (RHEL family, when `getenforce` says `Enforcing`)

SELinux stops Apache/nginx from opening network connections by default. Without this, the proxy returns
**503 Service Unavailable** and the audit log shows `denied { name_connect }`.

```bash
getsebool httpd_can_network_connect      # off → the proxy will be blocked
sudo setsebool -P httpd_can_network_connect 1
```

This boolean covers both Apache and nginx (`httpd_t`). It isn't needed when SELinux is Permissive or
Disabled, or on Debian/Ubuntu (AppArmor's default profiles don't block this). If your site's security
policy doesn't allow the boolean, allow only the port instead: `sudo semanage port -a -t http_port_t -p tcp 8085`
(this lets httpd connect to 8085 specifically; check with your admins).

### 9e. Firewall

Only 80/443 must be reachable from outside, and they already are if the main site works. **Don't open 8085**
publicly. With `BIND_ADDR=127.0.0.1` (section 8) it isn't reachable from outside at all.

## 10. Survive reboots

`deploy.sh` starts the container with `--restart=always`. Whether that brings it back after a reboot
depends on the engine:

- **Docker:** yes, as long as the daemon starts on boot: `sudo systemctl enable docker`.
- **Podman, rootful:** enable the service that restarts `--restart=always` containers at boot, if your
  Podman ships it (recent versions do): `systemctl list-unit-files | grep podman-restart`, then
  `sudo systemctl enable podman-restart.service`.
  If that unit doesn't exist, generate a systemd unit for the container
  (`sudo podman generate systemd --new --name ines-playground` on older Podman, or a Quadlet `.container`
  file on Podman ≥ 4.4) and enable it.
  Note: a unit generated with `--new` pins the image version. Regenerate it after each deploy, or keep
  using `podman-restart.service`.
- **Podman, rootless:** also run `sudo loginctl enable-linger <service user>`, and enable the user
  service as that user: `systemctl --user enable podman-restart.service`.

Test it once if you can (`sudo reboot`, then section 11), or at least check
`systemctl is-enabled podman-restart.service` / `docker`.

## 11. Verify end to end

From your machine (or anywhere with access):

```bash
curl -sI https://<host>/playground | head -3             # 301/302 to /playground/
curl -sI https://<host>/playground/ | head -1            # 200
curl -s  https://<host>/playground/ | grep -o 'assets/index-[^"]*' # asset names of the deployed version
curl -sI "https://<host>/playground/surveys_data/2019-04.csv" | head -1   # 200 (renamed file)
```

In a browser: open `https://<host>/playground/`. Pick a survey (try `April 2019 Survey` and
`1987* Survey (1987 Phase 1/2)`, both renamed), pick a question, and check that a chart appears with a
non-zero `# of Responses`. The browser's network tab should show no 404s.

If the main site embeds the app in an iframe, also check that page (see `playground/check_iframe.html`).

## 12. Routine deploys after the migration

```bash
# build machine, from ines-website/ (VPN on, if needed)
./build.sh v0.1.22
# server
cd ~ && ./deploy.sh v0.1.22        # with the same env vars you chose in section 8
```

Rolling back means running `./deploy.sh <older version>`, as long as its tar is still in
`~/app-image-tars/`. `versions.log` next to `deploy.sh` records what was deployed when. Delete old tars
and images now and then (`sudo podman image prune -a` removes images no container uses).

## 13. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `/bin/bash^M: bad interpreter` | Script has Windows (CRLF) line endings | `sed -i 's/\r$//' deploy.sh`; `.gitattributes` prevents it for new checkouts |
| `ssh: connect to host … port 22: Connection timed out` (build.sh / scp) | Not on the university VPN, or port 22 blocked on your network | Connect the VPN; or copy the tar another way |
| `fatal: tag 'vX' already exists` | Version reused | Pick an unused version (build.sh now stops before building) |
| `Not Found` page from Apache/nginx at `/playground` | No proxy rule, rule in a virtual host that doesn't serve this hostname, or a CMS rewrite catches it first | Section 9; check `httpd -S` / `nginx -T` |
| `503 Service Unavailable` | Container not running, wrong port, or SELinux blocking the proxy | `sudo podman ps`; `curl 127.0.0.1:8085`; section 9d (`ausearch -m avc -ts recent`) |
| `502 Bad Gateway` (nginx) | Same as 503 | Same as 503 |
| Blank page, 404s for `assets/index-….js` | Page is served from a URL other than `PRODUCTION_BASE_URL`, or an old version is still deployed there | Section 5; check which container serves the URL |
| Survey selected but no chart; 404 for `surveys_data/….csv` | CSVs missing from the image (empty `public/surveys_data` at build time) or file names don't match ids | Section 4 step 2; run the unit tests |
| Container gone after a reboot | Restart service not enabled | Section 10 |
| `Error: short-name resolution …` when building | Podman wants fully qualified image names | The Dockerfile's `node`/`nginx` images resolve via aliases; if not, use `docker.io/library/…` |

## Appendix: what was done on socsci5

For reference only. This is what socsci5 needed, not a recipe for every server.

- **Server:** RHEL-family Linux, Apache httpd on 80/443 serving the main INES site, SELinux enforcing,
  rootful Podman.
- **Deploy folder:** home directory with `deploy.sh` and `app-image-tars/`. `deploy.sh` had CRLF endings
  and was fixed with `sed -i 's/\r$//' deploy.sh`.
- **Container:** `sudo podman run -d -p 8085:80 --name ines-playground …` (via `deploy.sh`). Now with
  `--restart=always`, plus `sudo systemctl enable podman-restart.service` recommended.
- **Proxy:** `/playground` returned Apache's Not Found. A new `/etc/httpd/conf.d/playground.conf` was added:

  ```apache
  ProxyPass        /playground/ http://localhost:8085/
  ProxyPassReverse /playground/ http://localhost:8085/
  RedirectMatch    ^/playground$ /playground/
  ```

  Then `sudo setsebool -P httpd_can_network_connect 1`, `sudo apachectl configtest`,
  `sudo systemctl reload httpd`. (This guide uses `127.0.0.1` instead of `localhost` so the proxy never
  tries IPv6 `::1` first.)
- **Commands used to find this out:** `sudo ss -tlnp`, `systemctl status httpd apache2`, `sudo httpd -S`,
  `grep -ri proxypass /etc/httpd`.
- **Build machine (Windows):** Podman Desktop (VirtualMachinePlatform enabled from an admin PowerShell),
  Git Bash, Python via winget, `~/.ssh/config` alias `socsci` with a key in the server's
  `authorized_keys`, TAU VPN for scp.
