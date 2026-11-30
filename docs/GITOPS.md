# Homelab deployment

Production is **https://spectrumsdr.com**, namespace `myapps`. The browser
connects to RTL-SDR/HackRF over WebUSB or an optional local SoapySDR bridge.
One Go process serves the frontend and API. The container needs no USB access,
root privileges, writable filesystem, or persistent storage. Docker Compose
in this repository runs the same image locally.

Kubernetes configuration belongs to private
[neoscrib/homelab-gitops](https://github.com/neoscrib/homelab-gitops), locally
`~/code/k8s-migration`:

- `apps/spectrum-analyzer/`: combined Deployment and Service, HTTPRoute,
  dedicated certificate, image pin, and the combined-server rollout phase.
- `scripts/spectrum_analyzer_release.py`: local manifest preparation for each
  reviewed phase; it never writes to Kubernetes.
- `docs/spectrum-analyzer-combined-server.md`: rollout, verification and rollback.
- `infrastructure/config/gateways/`: shared Gateway and existing HTTPS listener.
- `clusters/homelab/spectrum-analyzer.yaml`: app pruning enabled; force off;
  Orphan deletion policy. The Certificate is protected from pruning.

The six-resource Flux adoption was approved on 2026-11-30. The operator also
explicitly approved completing the combined-server release in the live
environment. Do not reintroduce manual apply scripts or Gateway mutation here.
All workload changes and rollbacks go through Git and Flux.

## Image and release flow

`.github/workflows/publish.yml` builds one combined image,
`ghcr.io/neoscrib/spectrum-analyzer`, with source commit-SHA and `latest` tags.
It publishes only; it does not write Kubernetes or GitOps resources. The separate
nginx and API image builds are removed. Production selects the published source
SHA and verified GHCR digest in the GitOps repository; publishing `latest` alone
does not update the cluster.

The initial migration used these historical phases:

1. **prepare:** roll the frontend to Go on container port 8081, keeping the
   Service's public port 80 and `maxUnavailable: 0`. API routing still goes to
   the old API, which stays at one replica. Test frontend, WASM, offline readiness,
   and the new server's API through the frontend Service.
2. **cutover:** route all public requests to `spectrum-analyzer:80`, and retarget
   the legacy API Service to the same ready Go pods. Keep the old API pod running
   until the new route and both Service paths have been checked.
3. **retired:** scale the old API Deployment to zero. Its immutable old image and
   Service remain declared for compatibility and rollback; no resource is pruned.
   Only the combined image now has running application pods.

The operator subsequently approved removing both legacy API objects with
app-only pruning. They are no longer active rollback resources. The GitOps
pruning runbook records the deletion and recovery procedure; no Secret is
deleted, including the optional Secret named `spectrum-analyzer-api`.

Later releases preserve `phase:pruned` and update one combined image pin.
Use `scripts/spectrum_analyzer_release.py --phase pruned` with the new published
SHA and verified digest. The GitOps single-image updater
has a `spectrum-analyzer` mapping; this source does not automatically dispatch it.
Use the GitOps release helper to include a verified digest, then commit/push and
verify natural Flux reconciliation (or request reconciliation through Flux).

## Routing, credentials and recovery

The Go server dispatches `/api/` internally and serves the frontend from
`/app/static`. `/healthz` checks process health without calling RadioReference
or a TLE provider. The existing Gateway terminates TLS with `spectrumsdr-cert`;
cert-manager uses the existing Spaceship issuer. The retired API Service and
Deployment are removed; all production traffic uses `spectrum-analyzer:80`.

The running workload references existing `ghcr-pull` and optionally reads
`RR_APP_KEY` from Secret `spectrum-analyzer-api`. No new key is created. Users
still supply their own Premium login for RadioReference. Credentials and API
responses stay out of Git, logs and offline caches. If a key is introduced later,
use the GitOps repository's SOPS workflow.

Rollback reverses these phases: bring the old API back and verify it first,
restore API routing, then restore the saved nginx deployment spec/image if
needed. Reverting only the image to nginx would leave the wrong container port,
probes and security settings. The GitOps runbook retains the exact original
manifests and pins. Recreating the deleted legacy Service gives it a new UID
and explicitly requests its former ClusterIP, which must still be free. A
conflicting allocation requires a reviewed configuration change. Preserve the combined Service IP,
shared Gateway, certificate and browser-local state; do not use manual rollout
undo against an active Flux owner.
