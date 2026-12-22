# Run LifeLine from the release ZIP

This package is for local evaluation with synthetic accounts. It includes a built React frontend at `client/dist/`, the client and server source, both npm lockfiles, configuration templates, and documentation.

## Prerequisites

Install Node.js 24 LTS with npm and MongoDB Community 8.0. Start MongoDB on `127.0.0.1:27017` or set `MONGODB_URI` to a dedicated local evaluation database. npm needs access to its registry or a populated cache.

## Run the bundled build

Extract the ZIP and open a terminal inside the extracted `LifeLine/` directory.

```sh
npm --prefix server ci
npm --prefix client ci
cp -n server/.env.example server/.env
```

In `server/.env`, set `APP_ORIGIN=http://localhost:4173`, choose a dedicated local database name in `MONGODB_URI`, and set `JWT_SECRET` to a generated value. Generate a fresh value with the following command and keep it in your local environment.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Leave the API on port 3001 or update `client/.env` using its example. Start these commands in separate terminals from the extracted directory.

```sh
npm --prefix server start
```

```sh
npm --prefix client run preview
```

Open [http://localhost:4173](http://localhost:4173/) using the same hostname configured in `APP_ORIGIN`. The preview serves the bundled files and proxies `/api` to Express. Use `curl --fail http://localhost:4173/api/health` to check MongoDB connectivity. If you need to rebuild the frontend, run `npm --prefix client run build`.

Public registration creates a requester. The archive supplies no seeded accounts or live pilot settings. See [Local test settings and roles](../README.md#local-test-settings-and-roles) to set sample cities and a cooldown and to make a registered account an administrator or donor. The documented [synthetic rehearsal](phase-1-pilot-rehearsal.md) exercises donor and administrator workflows with isolated fixtures. See [deployment readiness](deployment-readiness.md) for remaining operational approvals and verification.

## Rebuild the ZIP from a Git checkout

With Bash, Git, tar, zip, unzip, Node.js and npm available, check out the desired release commit and run:

```sh
./scripts/package-release.sh
sha256sum artifacts/LifeLine-v0.1.1.zip
```

The script exports the committed tree, rebuilds the frontend, and verifies the ZIP. The default output directory is `artifacts/`. Pass a directory argument to write elsewhere.
