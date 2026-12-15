# INES playground

This app was built using Vite (and NodeJS + NPM).

### Language: `Typescript`
### Framework: `React`
### Graph Library: `nivo` (based on d3)

## Setup

Clone the project from the github repository.

Enter the folder.

Run the following commands:
```
npm install
npm run dev
```
Open `localhost:5137` and enjoy the hmr.

## Building docker image

Go to `ines-website` folder.

Run the following commands to bulid a new image

`npm run build`

`docker build -t ines-website-app .`

And then to run the image:

`docker run -d -p 80:80 ines-website-app:latest`

Note: the production image loads its JS, CSS and survey data from `https://socsci5.tau.ac.il/playground/`,
so running it locally does not show the code or data inside it. For a self-contained local image, build with
`--build-arg VITE_BASE_URL=/`.

## Tests

Tests run with podman only (no Node.js needed on the host). From `ines-website`, in Git Bash:

```
./scripts/test-podman.sh          # unit tests (Vitest), then e2e tests (Playwright) against a fresh container
./scripts/test-podman.sh unit     # unit tests only
./scripts/test-podman.sh e2e      # e2e tests only
./scripts/test-podman.sh serve    # build and run the self-contained image at http://localhost:8086
./scripts/test-podman.sh stop     # remove the test container and network
```

- Unit tests (`src/**/*.test.ts`) cover the graph/survey utilities and check that every survey in
  `surveyOptions.json` has matching metadata, question items and CSV columns (CSV checks are skipped for CSVs
  missing from `public/surveys_data`, which is not in git).
- E2E tests (`e2e/`) open every survey in the container, plot a chart and check the number of responses
  against a count made straight from the served CSV, plus filters, bubble charts and axis swapping.
  The HTML report is written to `playwright-report/`.

With Node.js installed, `npm test` and `npm run test:e2e` (against `E2E_BASE_URL`, default `http://localhost:8085`) also work.

## Deploy on server

> **Moving to a new server?** Follow [SERVER_MIGRATION.md](../SERVER_MIGRATION.md). The "Setup" notes below
> describe the old CentOS 7 + Docker server and are kept for history.

### Setup

The server is based on a deprecated version of centos (centos7) and it has firewalls which prevent downloading docker normally. 
We are therefore forced to install docker and its dependencies one-by-one, and this means going through "dependency hell" whenever we run into a bad/missing dependency.

Here are the main ones (use latest of centos-7 compatible files unless stated otherwise):
* docker-ce-20.XXX
  * docker-ce-cli
    * docker-buildx-plugin
    * docker-compose-plugin
  * containerd.io
    * libseccomp
    * container-selinux
  * docker-ce-rootless-extras-20.XXX
    * fuse-overlayfs
      * libfuse3.so.3 (=**fuse3-libs**)
    * slirp4netns
Note: `docker-ce-rootless-extras` & `docker-ce` are each other's dependencies and should be installed simultaniously.


They can be installed from: 
`https://download.docker.com/linux/centos/7/x86_64/stable/Packages/`
`https://vault.centos.org/centos/7/extras/x86_64/Packages/`
`https://vault.centos.org/7.9.2009/os/x86_64/Packages/`

`rpm` + `grep` can help discover missing dependencies.

`sudo yum install` can install the local files after they are moved to the server using `scp`

I pray thou shall never have to go through this process

Then:

`systemctl docker enable`

`systemctl docker start`

`docker ps` should hopefully work now.

Then:

Make sure the app is accessible from the outside world.
What we did: redirect from the main website to the port.
`...:80/playground` --> `...:8085/`

If `/playground` is changed in the future: look for it in the app and update it too.

### Update image

In your local environment:
```
./build.sh [version]   # Git Bash on Windows; uses podman (CONTAINER_ENGINE=docker for Docker)
```

In the server:
```
./deploy.sh [version]
```

You can verify the app is running with:
```
sudo podman ps
sudo podman logs ines-playground
```


## Scripts

*Our main inputs:*

### INES working file (index file for all survey questions)
Lists all questions from all surveys by category (tab), where "דמוגרפיה" is demography and the rest are "real" questions

For each question (row) and survey (column) the cell indicates what was the id of the question in that survey.

### What we don't yet have
- We don't yet have a mapping of each question and its type + scale.

- The file does not give an indication regarding the weights.

- It does not give an indication of 'special values', which are usually the same withing a survey but are not the same for all surveys.

### How we make up for absent data (TODO)

- The type + scale of the questions from the last 3 surveys are **hardcoded** to the survey meta json - `assets/surveys_meta/[survey_id].json`. The rest of the questions are **heuristically assumed to be categorial.**

- Weigths exist only in the last few surveys, and they start with either `w_` or `weight_` (for example `w_panel1` or `w_jews_panel1`). They're **hardcoded** using this heuristic **to each survey meta json.**

- Special values are treated like any other value

### build & deploy scripts

`build.sh` is in the root directory
`deploy.sh` is in the root directory of the server. It can be easily edited from `src/scripts/deploy.sh`