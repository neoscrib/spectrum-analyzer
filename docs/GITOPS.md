# Homelab deployment

Production is **https://spectrumsdr.com**, namespace `myapps`. The browser
connects to RTL-SDR/HackRF over WebUSB or an optional local SoapySDR bridge.
One Go process serves the frontend and API. The container needs no USB access,
root privileges, writable filesystem, or persistent storage. Docker Compose
in this repository runs the same image locally.

Kubernetes configuration belongs to private
[neoscrib/homelab-gitops](https://github.com/neoscrib/homelab-gitops), locally
`~/code/homelab-gitops`:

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
After a successful publish on the default branch (`master`), its dispatch job
requests one image update from private `neoscrib/homelab-gitops/main`. It passes
app ID `spectrum-analyzer` and the exact full-SHA tag exported by the build job;
that same output supplies the GHCR build tag. A failed publish skips dispatch,
and manual runs on other branches cannot publish or deploy.

Pull requests and default-branch pushes first run **Verify release** with Node 26,
Python bridge dependencies in an isolated virtual environment, and Playwright
Chromium. `npm run test:release` runs frontend and bridge unit tests, the
checked-in WASM regression suite, a production build, lazy-module/worker checks,
desktop/mobile layout, shared IQ replay, P25 Trunking control failover, live generated
CS16/CF32/CU8 bridge capture/recording and offline PWA checks. The gate launches and stops its own
ephemeral local Vite server. Set `CHROME_PATH` to use an installed Chrome locally,
or run `npx playwright install chromium`. A failed gate prevents image publication
and therefore prevents the GitOps dispatch. Pull requests never publish images.
The image build additionally runs the Go tests. `npm run test:wasm` retains the
full native Rust tests; `test:wasm-artifacts` needs no Rust toolchain. Large public
RF downloads, private recordings and physical radio tests remain explicit checks.
For local bridge checks, install `bridge/requirements.txt` in a Python virtual
environment and set `PYTHON` to that environment's interpreter.

The GitOps worker uses its own `GITHUB_TOKEN` to update the mapped Kustomize
image entry, validates that only the intended workload image changes, and
commits that one manifest. Flux deploys Git normally. The caller contains no
overlay paths, Kubernetes credentials, or per-app promotion script. The separate
nginx/API builds remain removed. Publishing `latest` alone is not deployment.

## Dispatch credential and verification

Actions Secret `HOMELAB_GITOPS_DISPATCH_TOKEN` holds a fine-grained PAT restricted
to `neoscrib/homelab-gitops` with **Actions: write**. The existing approved local
credential was provisioned through stdin; its value is never an input, output,
artifact or log. The source workflow's normal `GITHUB_TOKEN` publishes its own
package and cannot write the separate private repository. No reusable-workflow
sharing or Contents-write PAT is needed for this public-source dispatch.

Keep Actions enabled in both repos. After a release, check the source
**Publish image** run and its dispatch job, then the private repo's
**Dispatch deployed image update** run, its one-file commit and Flux Ready at
that Git revision. A successful HTTP dispatch only acknowledges queueing;
it does not prove the worker or deployment succeeded.

Automated releases use unique published SHA tags. Changing the tag clears the
previous digest so it cannot override the new image; repeating a selected tag
is a no-op and retains any existing digest. Do not overwrite old SHA tags.
Optional manually verified digests remain supported by the GitOps release helper.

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

Later releases automatically preserve `phase:pruned` and update one combined
image pin. For a reviewed manual promotion with a verified digest, use
`scripts/spectrum_analyzer_release.py --phase pruned`, then commit/push through
GitOps. Release rollback restores the prior combined image tag/digest in Git;
it does not require bringing back the split-image application.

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
