#!/usr/bin/env bash
# Install the fast-lane autopickup from a checkout of merged origin/main.
# Usage: install-autopickup.sh [--enable]
#   Without --enable: copy files, record the cutover and reload systemd (nothing runs).
#   With --enable:    additionally verify the units, enable/start both timers and register them in
#                     ~/.agent-desired-state.json.
# The cutover (only orders whose signed payment webhook arrives after it are picked up) is
# written once and never moved by a reinstall.
set -Eeuo pipefail

ENABLE=0
if [[ "${1:-}" == "--enable" ]]; then ENABLE=1; elif [[ $# -gt 0 ]]; then
  echo "usage: install-autopickup.sh [--enable]" >&2; exit 64
fi

SRC="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(git -C "$SRC" rev-parse --show-toplevel)"
# Read-only check (no fetch): the checkout may be the Coolify deploy tree.
HEAD_SHA="$(git -C "$REPO_ROOT" rev-parse HEAD)"
MAIN_SHA="$(git -C "$REPO_ROOT" ls-remote origin refs/heads/main | cut -f1)"
if [[ "$HEAD_SHA" != "$MAIN_SHA" ]]; then
  echo "install-autopickup: checkout is at $HEAD_SHA, not merged origin/main $MAIN_SHA" >&2; exit 1
fi
if [[ -n "$(git -C "$REPO_ROOT" status --porcelain -- ops/priority-evaluation)" ]]; then
  echo "install-autopickup: ops/priority-evaluation has uncommitted changes" >&2; exit 1
fi

# Fail closed: never install an autopickup.py without the retired-method guard (urgent-autofix-394; lost once on 19 Oct
# when an install from main overwrote the hot-fixed runtime, #22690). The guard must sit inside dispatch_measurement.
if ! awk '/^def dispatch_measurement\(/{f=1;next} f&&/^def /{exit} f&&/"official_method_retired_requires_admission"\)/{ok=1} END{exit !ok}' "$SRC/autopickup.py"; then
  echo "install-autopickup: autopickup.py lacks the official_method_retired_requires_admission guard in dispatch_measurement" >&2; exit 1
fi

BIN="$HOME/bin"
SHARE="$HOME/.local/share/priority-evaluation"
STATE="$HOME/.local/state/fastlane-autopickup"
FIN03_SHA256=3c4279ece626b820fabea45de8ad5f488cadf5c3fb424dccf39d64453474b201
FIN03_SOURCE="$SHARE/worker-assets/$FIN03_SHA256.tar.gz"
if [ -e "$FIN03_SOURCE" ]; then
  printf '%s  %s\n' "$FIN03_SHA256" "$FIN03_SOURCE" | sha256sum --check --status
elif [ -e "$SHARE/fin03-callback/paid-worker.json" ]; then
  echo "install-autopickup: configured FIN-03 worker bundle is missing" >&2
  exit 1
fi
UNITS="$HOME/.config/systemd/user"
install -d -m 700 "$SHARE" "$STATE" "$STATE/requests" "$HOME/jobs/fastlane-evaluations"
REPLY_GUARD="$HOME/jobs/fastlane-refusal-reply-guard-20260929"
install -d -m 700 "$REPLY_GUARD"
install -m 600 "$SRC/refusal-reply-prompt-template.md" "$REPLY_GUARD/PROMPT.md"
install -d -m 700 "$SHARE/runtime" "$HOME/wt" "$HOME/.local/state/bh" \
  "$HOME/.local/state/telegram-reply-broker/callback-status.d"
install -m 600 "$SRC/native-image-launch-preflight.patch" "$SHARE/native-image-launch-preflight.patch"
install -m 600 "$SRC/decisio-native-source-policy.json" "$SHARE/runtime/decisio-native-source-policy.json"
for f in autopickup.py hf_git_credential.py refusal_approval.py access_key_purge.py refund_approval.py sla_decision.py pod_runner.py pod_capacity.py paid_lane_caps.py paid-lane-caps.json lium_bounded_up.py recover_wald_capacity.py execution_source.py source_metadata.py native_source_selection.py ryotide-native-source-policy.json native_admission.py native_stage_launcher.py v16_allocation.py scoped_native_topup.py scoped_native_topup_operator.py v16_profiles.py decisio_catalogue_readiness.py v16_adoption.py jeff_runtime_preflight.py jeff_runtime_inspector.py ryotide_runtime_preflight.py ryotide_runtime_inspector.py ryotide_runtime_supplement.py ryotide_native_proof.py ryotide_supplement_metadata.py standardone_runtime_supplement.py krino_runtime_supplement.py torchcast_runtime_supplement.py lychee_runtime_supplement.py jeva_runtime_supplement.py chon_runtime_supplement.py cue_reflex_runtime_supplement.py sieve_runtime_supplement.py wps_decision_runtime_supplement.py karpo_decision_runtime_supplement.py starlord_runtime_supplement.py starlord_v2_runtime_supplement.py starlord_v22_runtime_supplement.py starlord_v24_runtime_supplement.py starlord_4b_v24_runtime_supplement.py starlord_4b_v25_runtime_supplement.py starlord_4b_v26_runtime_supplement.py starlord_27b_v25_runtime_supplement.py starlord_27b_v26_runtime_supplement.py vlx_decide_runtime_supplement.py vlx_decide_v11_runtime_supplement.py apus_reflex_runtime_supplement.py minimodels_decision_runtime_supplement.py minimodels_hard_candy_runtime_supplement.py quyet_runtime_supplement.py strands_decider_e2b_runtime_supplement.py verda_provider.py verda_deadman.py host_evidence.py decisor_runtime_inspector.py decisor_runtime_preflight.py decisor_shim.py decisor_native_preinput.py decisor_native_proof.py decisor_late_completion.py decisor_preprovider_reconcile.py official_score_v16.py official_scoring_v16.py PREP-OPEN-WEIGHTS-PROMPT.txt official_scoring.py official_score.py official-profiles.json release_render.py host_github.py public_artifacts.py measurement_dispatch.py measurement_driver.py measurement-profiles.json static_agent.py MEASUREMENT-CONTRACT.md METHOD-v1.5-ADDENDUM-PRICING.md METHOD-v1.5-ADDENDUM-PRICING-INTERPRETATION-1.md lfs_exact_fetch.py lfs_stream_to_pod.py pod_weights_streamer.py host_staging_glue.py build_model_dir_manifest.py aplomb_5090_preflight.py native_owner.py supplement_admission.py order_admission_registry.py catalogue_runtime_supplement.py catalogue_overlay_lock.py runtime_catalogue.json catalogue-repeat-recipes.json intake_review.py ranked_release_plan.py text-offer-bindings-empty.json fin03_worker.py; do
  install -m 600 "$SRC/$f" "$SHARE/runtime/$f"
done
if [ -f "$FIN03_SOURCE" ]; then
  (
    umask 077
    cd "$SHARE/runtime"
    bundle="fin03-bundle-$FIN03_SHA256"
    staging="$(mktemp -d .fin03-install.XXXXXXXX)"
    trap 'rm -rf -- "$staging"' EXIT
    tar --extract --gzip --file "$FIN03_SOURCE" --directory "$staging" --no-same-owner
    if [ ! -d "$bundle" ]; then
      mv -- "$staging" "$bundle"
      staging="$(mktemp -d .fin03-install.XXXXXXXX)"
    else
      diff -qr --exclude=__pycache__ -- "$staging" "$bundle"
    fi
    ln -s -- "$bundle" "$staging/fin03-bundle"
    mv -Tf -- "$staging/fin03-bundle" fin03-bundle
  )
fi
install -d -m 700 "$SHARE/runtime/pod_drivers"
for f in pod_driver_v16.py pod_driver.py pod_entry.sh pod_order_driver.py native_image.py aplomb_loader.py scored_marker.py; do
  install -m 600 "$SRC/pod_drivers/$f" "$SHARE/runtime/pod_drivers/$f"
done
python3 - "$SHARE/runtime" <<'VERIFY_PROFILES'
import sys
sys.path.insert(0, sys.argv[1])
import official_scoring
for benchmark in ('jevbench', 'imagejevbench'):
    official_scoring.profile(benchmark)
print('Official scorer/reference pins verified')
VERIFY_PROFILES
# CR-858: the paid-lane money caps (paid-lane-caps.json) are validated config. A shipped default that does not validate stops the
# install (nothing would be allowed to spend). An operator override under $STATE/config is never touched by an install; an
# invalid one only warns here (the runtime fails closed with the hold paid_lane_caps_invalid until it is fixed).
python3 - "$SHARE/runtime" "$STATE" <<'VERIFY_CAPS'
import sys
sys.path.insert(0, sys.argv[1])
import paid_lane_caps
print('Paid-lane caps default verified:', paid_lane_caps.load_default())
try:
    print('Paid-lane caps in force:', paid_lane_caps.load(sys.argv[2]))
except paid_lane_caps.CapsInvalid as exc:
    print('WARNING: paid-lane caps override is invalid, paid-lane spend holds (paid_lane_caps_invalid) until it is fixed:', exc, file=sys.stderr)
VERIFY_CAPS
# Apply the repository's idempotent schema before either worker can see new columns.
psql -X -q --single-transaction -v ON_ERROR_STOP=1 -d benchmarkheaven_accounts -f "$REPO_ROOT/db/accounts/001_init.sql" >/dev/null
# Review-first queue columns/statuses (intake_review.py reads them); idempotent.
psql -X -q --single-transaction -v ON_ERROR_STOP=1 -d benchmarkheaven_accounts -f "$REPO_ROOT/db/accounts/003_intake_review.sql" >/dev/null
install -m 700 "$SRC/worker.py" "$BIN/jevbench-priority-worker.py"
ln -sfn "$SHARE/runtime/autopickup.py" "$BIN/jevbench-autopickup.py"
# N95: the entry point must stay a symlink (a regular-file copy cannot import its runtime siblings); record the
# installed hash so the health check can flag later hand edits of the runtime.
[ -L "$BIN/jevbench-autopickup.py" ] && [ "$(readlink -f "$BIN/jevbench-autopickup.py")" = "$(readlink -f "$SHARE/runtime/autopickup.py")" ] \
  || { echo "install-autopickup: $BIN/jevbench-autopickup.py is not a symlink to the runtime" >&2; exit 1; }
printf '{\n  "sha256": "%s",\n  "source": "install-autopickup.sh %s",\n  "reason": "install from merged main",\n  "recorded_at": "%s"\n}\n' \
  "$(sha256sum < "$SHARE/runtime/autopickup.py" | cut -d' ' -f1)" "$HEAD_SHA" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  > "$SHARE/runtime/autopickup-install.json.tmp" && chmod 600 "$SHARE/runtime/autopickup-install.json.tmp" \
  && mv -f "$SHARE/runtime/autopickup-install.json.tmp" "$SHARE/runtime/autopickup-install.json"
install -m 644 "$SRC/jevbench-priority-worker.service" "$UNITS/jevbench-priority-worker.service"
install -m 644 "$SRC/jevbench-priority-worker.timer" "$UNITS/jevbench-priority-worker.timer"
install -m 755 "$SRC/jevbench-autopickup" "$BIN/jevbench-autopickup"
install -m 700 "$SRC/review.py" "$BIN/jevbench-review.py"
install -m 755 "$SRC/jevbench-review" "$BIN/jevbench-review"
install -m 755 "$SRC/jevbench-refund" "$BIN/jevbench-refund"
# Exact-order admission to a reviewed supplement as an audited data write (no code PR); imports the runtime modules above.
install -m 755 "$SRC/fastlane-admit" "$BIN/fastlane-admit"
install -m 755 "$SRC/fastlane-catalogue" "$BIN/fastlane-catalogue"
# Tracked mail watcher: keep the previous copy for rollback, install mode 0700, prove the binding by hash.
WATCH="$BIN/jevbench-priority-mail-watch.py"
if [ -f "$WATCH" ] && ! cmp -s "$SRC/jevbench-priority-mail-watch.py" "$WATCH"; then
  install -m 600 "$WATCH" "$WATCH.rollback-$(date -u +%Y%m%dT%H%M%SZ)"
fi
install -m 700 "$SRC/jevbench-priority-mail-watch.py" "$WATCH"
[ "$(sha256sum < "$SRC/jevbench-priority-mail-watch.py")" = "$(sha256sum < "$WATCH")" ] \
  || { echo "mail watcher install binding mismatch" >&2; exit 1; }
for f in autopickup-prompt-template.md autopickup-review-prompt-template.md autopickup-confirmation-template.txt \
         autopickup-result-public-template.txt autopickup-result-measured-template.txt autopickup-result-private-template.txt autopickup-refund-template.txt autopickup-refusal-template.txt autopickup-review-passed-template.txt autopickup-change-request-template.txt autopickup-change-request-tariff-template.txt autopickup-delay-template.txt autopickup-delay-status-template.txt autopickup-intake-approved-template.txt autopickup-intake-declined-template.txt; do
  install -m 600 "$SRC/$f" "$SHARE/$f"
done
for u in jevbench-priority-autopickup.service jevbench-priority-autopickup.timer \
         jevbench-priority-autopickup-health.service jevbench-priority-autopickup-health.timer \
         jevbench-priority-autopickup-evaluation@.service jevbench-priority-autopickup-xpost@.service \
         jevbench-native-owner@.service jevbench-intake-review-watch.service jevbench-intake-review-watch.timer; do
  install -m 644 "$SRC/$u" "$UNITS/$u"
done

python3 - "$STATE/config.json" "$HEAD_SHA" <<'PY'
import json, os, sys, tempfile
from datetime import datetime, timezone
path, sha = sys.argv[1], sys.argv[2]
try:
    config = json.load(open(path, encoding="utf-8"))
except FileNotFoundError:
    config = {}
config.setdefault("cutover", datetime.now(timezone.utc).isoformat(timespec="seconds"))
config["installed_revision"] = sha
fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
with os.fdopen(fd, "w") as handle:
    json.dump(config, handle, indent=2)
    handle.write("\n")
os.chmod(tmp, 0o600)
os.replace(tmp, path)
print("cutover:", config["cutover"])
PY

register_desired_state() {
python3 - "$HOME/.agent-desired-state.json" "$HEAD_SHA" <<'PY'
import json, os, shutil, sys, tempfile
from datetime import datetime, timezone
path, sha = sys.argv[1], sys.argv[2]
state = json.load(open(path, encoding="utf-8"))
now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
state.setdefault("jobs", {})["fastlane-autopickup"] = {
    "want": True,
    "why": ("Florian 29 Sep 2026: new paid fast-lane orders run fully autonomously (payment time, "
            "confirmation, owner handoff, evaluation, PR + bh-merge-queue release, result mail, "
            "@airesearch12 post only on a top-five change). 1-minute pickup + 4 daily sweeps; "
            "24/36 h alerts; at 48 h a refund decision card for Florian (no automatic refund). Kill switch: "
            "~/.local/state/fastlane-autopickup/KILL."),
    "unit": "jevbench-priority-autopickup.timer + jevbench-priority-autopickup-health.timer",
    "cwd": os.path.expanduser("~/jobs/fastlane-evaluations"),
    "source": f"model-market-comparison ops/priority-evaluation @ {sha}",
    "changed_at": now,
}
state["_changed"] = now
shutil.copy2(path, path + ".bak-fastlane-autopickup")
fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
with os.fdopen(fd, "w", encoding="utf-8") as handle:
    json.dump(state, handle, indent=1, ensure_ascii=False)
    handle.write("\n")
os.chmod(tmp, os.stat(path).st_mode & 0o777)
os.replace(tmp, path)
print("desired state: fastlane-autopickup registered")
PY
}

systemctl --user daemon-reload
if [[ "$ENABLE" == 1 ]]; then
  systemd-analyze --user verify "$UNITS/jevbench-priority-autopickup.service" \
    "$UNITS/jevbench-priority-autopickup-health.service" "$UNITS/jevbench-priority-autopickup.timer" \
    "$UNITS/jevbench-priority-autopickup-health.timer" "$UNITS/jevbench-intake-review-watch.service" \
    "$UNITS/jevbench-intake-review-watch.timer"
  systemctl --user enable --now jevbench-priority-worker.timer jevbench-priority-mail-watcher.timer \
    jevbench-priority-autopickup.timer jevbench-priority-autopickup-health.timer jevbench-intake-review-watch.timer
  register_desired_state
  systemctl --user list-timers 'jevbench-priority-autopickup*' --no-pager
else
  echo "Installed but not enabled. Rerun with --enable after review and merge."
fi
