# Neverfade POS Frontend — agent instructions

- Use the private Buildkite hosted pipeline neverfade-pos-frontend-build for builds, lint and Phase 3 browser regression.
- Do not run npm install, npm ci, frontend builds or Playwright browser installation on the VPS.
- Keep feature work isolated and require exact commit plus passing hosted checks before proposing a release.
- This pipeline is CI-only: it does not deploy or change the active Neverfade service.
- Preserve test reports and artifacts; never treat a pilot branch artifact as a release candidate.
- Do not add secrets, .env files, customer data or local build output to Git.
