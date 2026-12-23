# Helm Charts

Helm charts for deploying the Staff Portal on OpenShift.

## Charts

- [crunchy-postgres](./crunchy-postgres/README.md) — Crunchy Postgres cluster
- [tools](./tools/README.md) — Staff Portal application tools
- [deployment](./deployment/README.md) — Staff Portal application deployment

## Usage

1. Install the tools listed in [Prerequisites](./PREREQUISITES.md)
2. Log into the OpenShift cluster:
   ```sh
   oc login --token=<your-token> --server=https://api.silver.devops.gov.bc.ca:6443
   ```
   Get your token from the [OpenShift console](https://console.apps.silver.devops.gov.bc.ca) under your profile → **Copy login command**
3. Run the install/upgrade commands found in the linked chart README files above
