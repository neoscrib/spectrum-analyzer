# Homelab deployment

Production is **https://spectrumsdr.com**, namespace `myapps`. The browser
connects to RTL-SDR/HackRF over WebUSB or an optional local SoapySDR bridge.
The cluster runs nginx and a Go API; neither requires USB access or persistent
storage. Docker Compose in this repository remains the local deployment path.

Kubernetes configuration has moved to the private
[neoscrib/homelab-gitops](https://github.com/neoscrib/homelab-gitops) repository:

- `apps/spectrum-analyzer/`: both Deployments, both Services, the HTTPRoute,
  the dedicated `spectrumsdr-cert` Certificate and both image pins.
- `infrastructure/config/gateways/`: the shared `myapps-gateway`, including
  its existing `spectrumsdr-https` listener.
- `clusters/homelab/spectrum-analyzer.yaml`: the app's Flux child definition.
- `docs/spectrum-analyzer-adoption.md`: review gates, checks and rollback.

**Ownership handoff:** the operator approved activation on 2026-11-30, including
publishing the existing local app commit. The GitOps deployment runbook records
the six-resource adoption and verification. Removing the old
`deploy/kubernetes/` files and Gateway-editing helper does not itself change the
cluster. Do not reintroduce manual apply scripts or copy the manifests back
here. The shared
Gateway remains outside the app unit and its Flux candidate stays suspended.

## Images and future promotion

`.github/workflows/publish.yml` currently publishes the frontend and API to
GHCR, tagging both with the source commit SHA. It does not deploy to Kubernetes.
The homelab preparation preserves the currently running tags and digests.
Publishing `latest` does not update the cluster.

After the ownership handoff is approved and verified, the intended release flow
is: publish both images successfully, then dispatch one update to the private
GitOps repository with app ID `spectrum-analyzer` and their shared published
tag. That update must change both image entries atomically in one Git commit.
The shared updater currently supports single-image apps; paired promotion is
the next implementation step, and no Spectrum dispatch caller is enabled yet.
The public source repository cannot call the private reusable workflow directly.
Use the existing `workflow_dispatch` approach when paired support is ready;
keep the repository-scoped Actions-write token in Actions Secrets, never here.

## Routing, credentials and recovery

The HTTPRoute sends `/api` to `spectrum-analyzer-api:8081` and `/` to
`spectrum-analyzer:80`. The existing Gateway listener terminates TLS with
`spectrumsdr-cert`; cert-manager renews it through the existing Spaceship issuer.
Do not edit the shared listener from this source repository or commit generated
TLS Secret data.

Both workloads reference the existing `ghcr-pull` Secret. The API optionally
reads `RR_APP_KEY` from Secret `spectrum-analyzer-api`. That Secret was absent
at the 2026-11-30 checkpoint, so RadioReference developer-key lookup is
unconfigured. Radio reception and saved/manual aliases remain usable. If the
key is enabled later, use the GitOps repository's reviewed SOPS process.
Users still supply their own RadioReference Premium login. Credentials and
API responses must not enter the offline cache, Git, logs or CI artifacts.

Verify both Deployments, TLS, route acceptance, `/api/armer/aliases`, and the
browser's offline-ready state after adoption or release. USB permissions and
browser-local preferences stay on the user's computer. HTTP checks cannot
validate physical-radio reception.

Once Flux owns the resources, roll back a release by restoring **both** image
pins in Git. Emergency manual recovery first requires pausing the relevant
Flux owners as documented in the GitOps runbook; otherwise reconciliation can
undo the intervention. Do not delete the app or alter the shared Gateway as a
rollback step.
