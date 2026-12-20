"""Replay the paid scoring continuation on the tracked synthetic scorer fixture."""
from contextlib import ExitStack
from copy import deepcopy
import json
from datetime import timedelta
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import Mock, patch

import autopickup as pickup
from test_v16_profiles import fixture
import v16_adoption as adoption
import v16_profiles as profiles


RID = "00000000-0000-4000-8000-000000000001"
GENERATION = "synthetic-score-continuation"


def pin(path):
    return {"path": str(path), "sha256": profiles._sha(path)}


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))
    return pin(path)


class ScoringContinuationTests(unittest.TestCase):
    @staticmethod
    def adapter_output():
        return {
            "system_key": "synthetic",
            "score": 0.5,
            "aggregate": {
                "status": {"rows": 1500},
                "decision_limit": {"limit_s": 10, "treatment": "share", "speed_n": 1500,
                                   "n_over_limit": 1, "n_over_limit_answered_ok": 1},
                "cost": {"usd_per_1000": 0.03, "list_usd_per_1000": 0.05, "gpu_time_usd_per_1000": 0.03},
            },
        }

    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        refs, baseline, self.manifest, raw, meta = fixture(root, include_scorer=False)
        # Real pin validation and host receipts, with an isolated adapter response
        # supplied by each test. The installed legacy adapter cannot produce it.
        scorer = refs / "score_v17.py"
        scorer.write_text("# synthetic, never executed\n")
        self.scorer_pin = pin(scorer)
        stack.enter_context(patch.object(pickup, "V18_SCORER_SHA256", self.scorer_pin["sha256"]))
        profile_manifest = json.loads(self.manifest.read_text())
        profile = profile_manifest["profiles"]["jevbench"]
        profile["files"][scorer.name] = self.scorer_pin
        profile["decision_limit"] = {"limit_s": 10, "treatment": "share"}
        profile["cost_policy"] = "min_list_gpu_time"
        write(self.manifest, profile_manifest)
        rows = raw.read_text().splitlines()
        slow_answer = json.loads(rows[0])
        slow_answer["latency_s"] = 11
        rows[0] = json.dumps(slow_answer)
        raw.write_text("\n".join(rows) + "\n")
        self.root = root
        self.job = root / "orders" / RID
        self.row = {"id": RID, "benchmarks": ["jevbench"], "visibility": "private",
                    "status": "paid", "stripe_mode": "live", "synthetic_test": False,
                    "paid_at": (pickup.utcnow() - timedelta(hours=1)).isoformat(), "evaluation_status": "pending"}
        state_root = root / "state"
        rotation = root / "rotation.py"
        rotation.touch()
        stack.enter_context(patch.multiple(pickup, STATE_ROOT=state_root, JOB_ROOT=self.job.parent,
                                         load_row=Mock(return_value=self.row),
                                         git=Mock(side_effect=lambda _, *args: "b" * 40 if args[-1] == "HEAD^{tree}" else "a" * 40),
                                         update_row=Mock(), wake_owner=Mock(return_value="fixture-native")))
        stack.enter_context(patch.multiple(profiles, STATE_ROOT=state_root, ROTATION_TOOL=rotation,
                                         measure=Mock(side_effect=AssertionError("unexpected new measurement"))))
        plan = json.loads(self.manifest.read_text())
        plan["profiles"]["jevbench"]["files"]["baseline.json"] = write(
            root / "plan.json", {**baseline, "phase": "measurement_plan", "G_med": None})
        plan_pin = write(root / "plan-profile.json", plan)
        items = write(root / "inputs.json", {"synthetic": True})
        id_map = write(root / "id-map.json", {"synthetic": True})
        freeze = write(root / "freeze.json", {
            "release": GENERATION, "counts": {"selfhosted_input": 1500},
            "input_sha256": {"selfhosted": items["sha256"]},
            "file_sha256": {"frozen/gold.jsonl": pin(refs / "gold.jsonl")["sha256"],
                            "frozen/id-map.json": id_map["sha256"]},
        })
        self.freeze = Path(freeze["path"])
        measurement = write(root / "measurement.json", {
            "schema_version": 1, "method": "jevbench-v16",
            "code": {"pod_drivers/pod_driver.py": pin(Path(profiles.__file__).parent / "pod_drivers/pod_driver_v16.py")},
            "inputs": {"jevbench": {"count": 1500, "items": items}},
        })
        measured = profiles.measurement_pins(measurement["path"])
        runner = self.job / "trusted-runner"
        runtime = {"backend": "gpu_pod", "credential": "none", "model": "synthetic",
                   "price_input_per_m": 0.03, "price_output_per_m": 0.15}
        runner_files = {"MEASUREMENT-META.json": {"jevbench": meta}, "RUNTIME.json": {"jevbench": runtime},
                        "POD-RECIPE.json": {"kind": "http_typesafe"}}
        inventory = {name: {"sha256": write(runner / name, value)["sha256"]} for name, value in runner_files.items()}
        upstream = write(runner / "UPSTREAM-MANIFEST.json", {"source_commit": "fixture", "files": inventory})
        trusted = {"manifest_sha256": upstream["sha256"], "source_commit": "fixture",
                   "files": {name: item["sha256"] for name, item in inventory.items()}}
        source = {}
        for role in ("model", "code"):
            (self.job / "source" / role).mkdir(parents=True)
            details = {"url": "https://example.invalid/synthetic", "commit": "a" * 40, "tree": "b" * 40}
            receipt = write(self.job / "source" / f"FETCH-RECEIPT-{role}.json", {"which": role, **details})
            source[role] = {**details, "receipt_sha256": receipt["sha256"]}
        review_dir = self.job / "review"
        admission_pin = write(review_dir / "V16-PROFILE-ADMISSION.json", {
            "schema_version": 1, "verdict": "ACCEPTED", "order_id": RID,
            "generation": GENERATION, "draw_release": GENERATION, "source_pins": source,
            "rotation_tool_sha256": pin(rotation)["sha256"], "recipe_sha256": inventory["POD-RECIPE.json"]["sha256"],
            "references": {"measurement": measurement, "scoring": plan_pin, "freeze": freeze, "id_map": id_map},
        })
        acceptance_pin = write(review_dir / "V16-PROFILE-REVIEW.json", {
            "verdict": "ACCEPTED", "reviewer_engine": "claude", "admission_sha256": admission_pin["sha256"],
        })
        pins = {**source, "trusted_runner": trusted, "official_measurement": measured,
                "official_methods": profiles.official_scoring.pins(["jevbench"], plan_pin["path"])}
        review = {"schema_version": 1, "verdict": "PASS", "source_pins": pins,
                  "summary": "Synthetic binding only", "checks": ["Synthetic fixture"], "findings": []}
        self.source_review = write(review_dir / "CODE-REVIEW.md", review)
        gate = {"verdict": "PASS", "review_sha256": self.source_review["sha256"],
                "review_result": review, "source_pins": pins}
        write(review_dir / "GATE.json", gate)
        state = pickup.load_state(RID)
        state["v16_profile_admission"] = {"verdict": "ACCEPTED", "receipt_sha256": admission_pin["sha256"],
                                         "independent_review_sha256": acceptance_pin["sha256"]}
        state["source_review_gate"] = gate
        pickup.save_state(state)
        host = state_root / "measurements" / RID / GENERATION / "jevbench"
        host.mkdir(parents=True)
        self.raw = host / "raw.jsonl"
        shutil.copyfile(raw, self.raw)
        self.raw_digest = pin(self.raw)["sha256"]
        self.receipt = write(host / "receipt.json", {"rows": 1500, "pins": measured, "raw_sha256": self.raw_digest})
        pickup.evaluate_v16_generation(RID, self.job, {})
        pickup.update_row.reset_mock()
        self.initial_state = pickup.load_state(RID)
        self.review = root / "scoring-review.json"
        job, state, package = pickup.v16_scoring_subject(RID)
        self.binding, _, _ = adoption.scoring_binding(job, state, package, self.manifest)
        self.peer = {"schema_version": 1, "verdict": "ACCEPTED", "reviewer_engine": "claude",
                     "binding_sha256": adoption.binding_sha256(self.binding)}
        write(self.review, self.peer)

    def tearDown(self):
        profiles.measure.assert_not_called()
        pickup.update_row.assert_not_called()

    def test_completed_profile_uses_original_receipt_and_recomputes(self):
        self.assertEqual(self.initial_state["operational_hold"]["reason"], pickup.V16_BASELINE_HOLD)
        with patch.object(adoption.official_scoring, "run", return_value=self.adapter_output()) as score:
            for _ in range(2):
                self.assertEqual(pickup.continue_v16_scoring(RID, self.manifest, self.review), self.binding)
            score.assert_called_once()
        state = pickup.load_state(RID)
        for field in ("v16_profile_admission", "source_review_gate", "v16_host_measurements"):
            self.assertEqual(state[field], self.initial_state[field])
        self.assertEqual(pin(Path(self.receipt["path"])), self.receipt)
        self.assertEqual(pin(self.raw)["sha256"], self.raw_digest)
        self.assertEqual(state["operational_hold"]["reason"], pickup.V16_SCORED_HOLD)
        scored = state["v16_official_measurements"][GENERATION]
        self.assertEqual(scored["inputs"]["raw_hashes"], {"jevbench": self.raw_digest})
        self.assertEqual(scored["aggregates"]["jevbench"]["aggregate"]["status"]["rows"], 1500)
        effects = Mock(spec=pickup.Effects, last_board_entry=1)
        for _ in range(2):
            self.assertTrue(pickup.handoff_v16_measured_delivery(self.row, state, effects, pickup.utcnow()))
        effects.board.assert_called_once()
        effects.mail.assert_not_called()

        write(self.job / "release/RESULT.json", {
            "request_id": RID, "outcome": "delivered", "visibility": "private",
            "review": {**self.source_review, "path": "review/CODE-REVIEW.md"},
            "receipts": [{**pin(self.job / "results/OFFICIAL-SCORES.json"), "path": "results/OFFICIAL-SCORES.json"}],
            "results": [{"benchmark": "jevbench", "version": "v1.6.1", "score": scored["scores"]["jevbench"]}],
        })
        with self.assertRaisesRegex(pickup.PickupError, "independent recomputation is missing"):
            pickup.verify_result(self.row, self.job, state, effects)
        recomputed = pickup.trusted_recompute(RID, self.job)
        self.assertEqual(recomputed["official_inputs"]["scoring_binding_sha256"], self.peer["binding_sha256"])
        verified = pickup.load_state(RID)
        self.assertEqual(pickup.verify_result(self.row, self.job, verified, effects)["outcome"], "delivered")
        stale = deepcopy(verified)
        del stale["independent_recompute"]["aggregates"]["jevbench"]["aggregate"]["decision_limit"]
        with self.assertRaisesRegex(pickup.PickupError, "missing_10s_share_evidence"):
            pickup.verify_result(self.row, self.job, stale, effects)
        (self.job / scored["inputs"]["raw_paths"]["jevbench"]).write_text("different synthetic copy")
        with self.assertRaisesRegex(pickup.PickupError, "raw scorer input changed"):
            pickup.verify_result(self.row, self.job, verified, effects)

    def test_paid_checkout_delivers_the_frozen_checkout_score_once(self):
        refs = self.root / "refs"
        manifest_data = json.loads(self.manifest.read_text())
        profile = manifest_data["profiles"]["jevbench"]
        del profile["decision_limit"], profile["cost_policy"], profile["files"]["score_v17.py"]
        scorer = refs / "score_v16.py"
        scorer.write_text("# synthetic, never executed\n")
        profile["files"][scorer.name] = pin(scorer)
        checkout = write(self.root / "checkout-profile.json", manifest_data)
        state = pickup.load_state(RID)
        admission_path = self.job / "review/V16-PROFILE-ADMISSION.json"
        admission = json.loads(admission_path.read_text())
        admission["references"]["scoring"] = checkout
        admission_pin = write(admission_path, admission)
        independent = write(self.job / "review/V16-PROFILE-REVIEW.json", {
            "verdict": "ACCEPTED", "reviewer_engine": "claude", "admission_sha256": admission_pin["sha256"]
        })
        state["v16_profile_admission"].update(receipt_sha256=admission_pin["sha256"],
                                             independent_review_sha256=independent["sha256"])
        gate = state["source_review_gate"]
        methods = profiles.official_scoring.pins(["jevbench"], checkout["path"])
        gate["source_pins"]["official_methods"] = methods
        review = gate["review_result"]
        review["source_pins"]["official_methods"] = methods
        gate["review_sha256"] = write(self.job / "review/CODE-REVIEW.md", review)["sha256"]
        write(self.job / "review/GATE.json", gate)
        pickup.save_state(state)
        offer_id = "1" * 64
        expires = int(pickup.utcnow().timestamp()) + 3600
        self.row.update(visibility="public", access_type="open_weights", email="synthetic@example.invalid",
                        model_name="Synthetic v2", ranked_checkout_offer={"id": offer_id, "mode": "scores_only", "expiresAt": expires},
                        delivery_email_status="not_due")
        bindings = {"mode": "scores_only", "expiresAt": expires, "synthetic": False,
                    "drawRelease": GENERATION, "scoringProfileSha256": checkout["sha256"],
                    "drawFreezeSha256": admission["references"]["freeze"]["sha256"],
                    "scoringEligibilityReceiptSha256": "2" * 64}
        registry = pickup.STATE_ROOT / "config/text-offer-bindings.json"
        write(registry, {offer_id: bindings})
        now = pickup.utcnow()
        sent = []
        effects = Mock(spec=pickup.Effects, dry_run=True, last_board_entry=1)
        effects.board.return_value = True

        def offline(benchmark, raw, meta, expected, *, manifest):
            self.assertEqual((benchmark, raw, expected, manifest), ("jevbench", self.raw, methods, checkout["path"]))
            return {"system_key": "synthetic", "score": 80.0, "aggregate": {
                "status": {"status": "complete", "rows": 1500, "missing": 0},
                "full_coverage": True, "v16": {"n_items": 1500},
                "cost": {"usd_per_1000": 0.03, "common_basis": {"n_items": 1499}},
                "axes": dict.fromkeys(("intelligence", "calibration", "speed", "cost"), 80.0),
                "scores": {"A": 80.0},
            }}

        def db_update(_, assignments, guard="TRUE"):
            if assignments == "delivery_email_status='sent'":
                self.row["delivery_email_status"] = "sent"
            elif assignments.startswith("result_delivered_at="):
                self.row["result_delivered_at"] = now.isoformat()
            return True

        def email(*args, **kwargs):
            sent.append(now)
            return True, ""

        effects.mail.side_effect = email
        with patch.object(adoption.official_scoring, "run", side_effect=offline) as score, \
                patch.multiple(pickup, SHARE_ROOT=Path(__file__).parent, update_row=Mock(side_effect=db_update),
                               stage_transactional_mail=Mock(return_value="synthetic-envelope"),
                               audited_sends=Mock(side_effect=lambda *_: sent)):
            self.assertEqual(pickup.evaluate_v16_generation(RID, self.job, self.row), 0)
            score.assert_called_once()
            state = pickup.load_state(RID)
            measured = state["official_measurement"]
            self.assertEqual(measured["inputs"]["checkout_offer_id"], offer_id)
            self.assertEqual(measured["inputs"]["host_receipt_sha256"], self.receipt["sha256"])
            self.assertNotIn("decision_limit", measured["aggregates"]["jevbench"]["aggregate"])

            # A stale saved offer or changed receipt cannot stage an outbound envelope.
            write(registry, {offer_id: {**bindings, "scoringProfileSha256": "f" * 64}})
            pickup.advance_delivery(self.row, state, self.job, effects, now)
            effects.mail.assert_not_called()
            pickup.stage_transactional_mail.assert_not_called()
            write(registry, {offer_id: bindings})
            receipt_path = Path(self.receipt["path"])
            original_receipt = receipt_path.read_bytes()
            receipt_path.write_bytes(original_receipt + b"\n")
            pickup.advance_delivery(self.row, pickup.load_state(RID), self.job, effects, now)
            effects.mail.assert_not_called()
            receipt_path.write_bytes(original_receipt)

            for _ in range(2):
                pickup.advance_delivery(self.row, pickup.load_state(RID), self.job, effects, now)
            self.assertEqual(len(sent), 1)
            self.assertEqual(self.row["result_delivered_at"], now.isoformat())
            pickup.stage_transactional_mail.assert_called_once()
            effects.mail.assert_called_once()
            self.assertTrue(effects.mail.call_args.kwargs["standard_window"])
            body = effects.mail.call_args.args[2]
            persisted_summary = pickup.load_state(RID)["measured_summary"]
            _, retry_body = pickup.measured_result_message(self.row, persisted_summary)
            self.assertEqual(body, retry_body)
            self.assertIn("Synthetic v2 — JevBench v1.6 checkout: score 80.00", body)
            self.assertIn("Intelligence 80.00, Calibration 80.00, Speed 80.00, Cost 80.00", body)
            self.assertIn("Placements are provisional until the release review.", body)
            self.assertIn("base-model estimate", body)
            self.assertEqual(sum(call.kwargs.get("kind") == "handoff" for call in effects.board.call_args_list), 1)
            score.assert_called_once()  # delivery revalidates the original score and does not rescore

    def test_checkout_waits_for_temporary_mail_gate_or_hands_off_before_deadline(self):
        now = pickup.utcnow()
        retry = now.replace(microsecond=0) + timedelta(hours=12)
        state = pickup.load_state(RID)
        effects = Mock(spec=pickup.Effects, dry_run=True)
        effects.mail.return_value = (False, "gate_refused")
        effects.last_refusal = {"class": "temporary", "reason": "weekend", "recheck_at": retry.isoformat()}
        with patch.multiple(pickup, update_row=Mock(return_value=True),
                            stage_transactional_mail=Mock(return_value="fixture-envelope")):
            self.assertFalse(pickup.send_tracked_mail(
                self.row, state, "result_mail", "delivery_email_status", "fixture", "fixture",
                effects, now, standard_window=True))
            step = pickup.step(state, "result_mail")
            self.assertEqual(step["attempts"], 0)
            self.assertEqual(pickup.parse_ts(step["next_at"]), retry)
            self.assertTrue(effects.mail.call_args.kwargs["standard_window"])
            effects.last_refusal["recheck_at"] = (now + timedelta(hours=55)).isoformat()
            with self.assertRaisesRegex(pickup.PickupError, "owner reconciliation"):
                pickup.send_tracked_mail(
                    self.row, state, "result_mail", "delivery_email_status", "fixture", "fixture",
                    effects, retry, standard_window=True)
            self.assertEqual(step["status"], "exhausted")

    def test_first_delivery_uses_exact_recomputed_result_and_rejects_stale_method(self):
        output = self.adapter_output()
        with patch.object(adoption.official_scoring, "run", return_value=output):
            pickup.continue_v16_scoring(RID, self.manifest, self.review)
        scores_file = self.job / "results/OFFICIAL-SCORES.json"
        write(self.job / "release/RESULT.json", {
            "request_id": RID, "outcome": "delivered", "visibility": "private",
            "review": {**self.source_review, "path": "review/CODE-REVIEW.md"},
            "receipts": [{**pin(scores_file), "path": "results/OFFICIAL-SCORES.json"}],
            "results": [{"benchmark": "jevbench", "version": "v1.6.1", "score": output["score"]}],
        })
        recomputed = pickup.trusted_recompute(RID, self.job)
        self.assertEqual(recomputed["aggregates"]["jevbench"], output)
        self.assertEqual(recomputed["receipt_hashes"]["results/OFFICIAL-SCORES.json"], pin(scores_file)["sha256"])
        state = pickup.load_state(RID)
        recipient = "synthetic@example.invalid"
        self.row.update(email=recipient, evaluation_status="ready_for_release", release_status="pending",
                        delivery_email_status="not_due")
        effects = Mock(spec=pickup.Effects, dry_run=True)
        effects.mail.return_value = (True, "")
        effects.board.return_value = True
        now = pickup.utcnow()

        def db_update(_, assignments, guard="TRUE"):
            if assignments == "release_status='verified'":
                self.row["release_status"] = "verified"
            elif assignments == "delivery_email_status='sent'":
                self.row["delivery_email_status"] = "sent"
            return True

        with patch.multiple(pickup, SHARE_ROOT=Path(__file__).parent, gate=Mock(return_value=(True, "")),
                            update_row=Mock(side_effect=db_update),
                            stage_transactional_mail=Mock(return_value="synthetic-envelope")):
            stale = deepcopy(state)
            del stale["independent_recompute"]["official_inputs"]["official_methods"]["profiles"]["jevbench"]["decision_limit"]
            pickup.advance_delivery(self.row, stale, self.job, effects, now)
            effects.mail.assert_not_called()

            self.row["release_status"] = "verified"
            stale = deepcopy(state)
            stale["verified"] = pickup.verify_result(self.row, self.job, state, effects)
            stale["independent_recompute"]["aggregates"]["jevbench"]["aggregate"]["cost"]["usd_per_1000"] = 0.05
            pickup.advance_delivery(self.row, stale, self.job, effects, now)
            effects.mail.assert_not_called()
            self.assertEqual(stale["operational_hold"]["reason"], "v16_delivery_scoring_evidence_requires_reconciliation")

            state["verified"] = pickup.verify_result(self.row, self.job, state, effects)
            stale = deepcopy(state)
            stale["verified"]["results"][0]["score"] = 0.25
            effects.board.reset_mock()
            for _ in range(3):
                pickup.advance_delivery(self.row, stale, self.job, effects, now)
            effects.mail.assert_not_called()
            pickup.stage_transactional_mail.assert_not_called()
            effects.board.assert_called_once()
            message, owner = effects.board.call_args.args
            self.assertEqual(owner, "fixture-native")
            self.assertIn(pickup.order_ref(RID), message)
            self.assertIn(pickup.V16_DELIVERY_SCORING_HOLD, message)
            self.assertIn(pickup.deadline_for(self.row).isoformat(), message)
            self.assertEqual(stale["operational_hold"]["reason"], pickup.V16_DELIVERY_SCORING_HOLD)

            pickup.advance_delivery(self.row, state, self.job, effects, now)
            subject = "Benchmark Heaven evaluation order 00000000: your result"
            expected = pickup.read_template("autopickup-result-private-template.txt").replace(
                "{{ORDER_REF}}", "00000000").replace("{{RESULT_LINES}}", "JevBench (v1.6.1 method): score 0.50")
            pickup.stage_transactional_mail.assert_called_once_with(self.row, "result_mail", subject, expected)
            effects.mail.assert_called_once_with(recipient, subject, expected, outbox_id="synthetic-envelope")

    def test_guard_allows_direct_scoring_with_both_checks(self):
        output = self.adapter_output()
        with patch.object(adoption, "baseline_complete", return_value=True), \
                patch.object(profiles, "score", return_value=output) as score:
            result = pickup.score_measurement(RID, self.job)
            self.assertEqual(result["aggregates"]["jevbench"], output)
            score.assert_called_once_with(self.job, self.raw)
        self.assertEqual(pickup.load_state(RID)["official_measurement"], result)

    def test_guard_rejects_bad_pins_before_either_v16_scoring_route(self):
        _, _, package = pickup.v16_scoring_subject(RID)
        continuation = {"binding": self.binding, "independent_review": pin(self.review)}
        pins = package[2]
        for field, replacement, reason in (
            ("files", {}, "requires_pinned_score_v17"),
            ("files", {"score_v17.py": {**self.scorer_pin, "sha256": "0" * 64}}, "requires_pinned_score_v17"),
            ("decision_limit", {"limit_s": 10, "treatment": "hard"}, "requires_10s_share_limit"),
            ("decision_limit", {"limit_s": 20, "treatment": "share"}, "requires_10s_share_limit"),
            ("cost_policy", "list", "requires_min_list_gpu_time"),
        ):
            wrong_pins = deepcopy(pins)
            wrong_pins["profiles"]["jevbench"][field] = replacement
            gate = {"review_sha256": self.source_review["sha256"],
                    "source_pins": {**self.initial_state["source_review_gate"]["source_pins"],
                                    "official_methods": wrong_pins}}
            with self.subTest(field=field, replacement=replacement), \
                    patch.object(pickup, "validate_review_gate", return_value=gate), \
                    patch.object(adoption, "scoring_continuation", return_value=(wrong_pins, self.raw)), \
                    patch.object(profiles, "score") as direct, patch.object(adoption, "score_continuation") as resumed:
                for record in (None, continuation):
                    with self.assertRaisesRegex(pickup.measurement_dispatch.OperationalHold, reason):
                        pickup.score_measurement(RID, self.job, continuation=record)
                direct.assert_not_called()
                resumed.assert_not_called()
        self.assertEqual(pickup.load_state(RID), self.initial_state)
        self.assertFalse((self.job / "results/OFFICIAL-SCORES.json").exists())

    def test_guard_rejects_adapter_output_without_share_limit_or_minimum_cost(self):
        for field, key, value, reason in (
            ("decision_limit", "limit_s", 11, "missing_10s_share_evidence"),
            ("decision_limit", "treatment", "hard", "missing_10s_share_evidence"),
            ("decision_limit", "speed_n", 1499, "missing_10s_share_evidence"),
            ("cost", "gpu_time_usd_per_1000", None, "invalid_min_list_gpu_time_cost"),
            ("cost", "list_usd_per_1000", float("nan"), "invalid_min_list_gpu_time_cost"),
            ("cost", "usd_per_1000", 0.05, "invalid_min_list_gpu_time_cost"),
        ):
            output = self.adapter_output()
            output["aggregate"][field][key] = value
            with self.subTest(field=field, key=key), patch.object(adoption.official_scoring, "run", return_value=output):
                with self.assertRaisesRegex(pickup.measurement_dispatch.OperationalHold, reason):
                    pickup.continue_v16_scoring(RID, self.manifest, self.review)
        self.assertEqual(pickup.load_state(RID), self.initial_state)
        self.assertFalse((self.job / "results/OFFICIAL-SCORES.json").exists())

    def test_guard_checks_cached_score_even_when_inputs_match(self):
        output = self.adapter_output()
        output["aggregate"]["cost"].update(usd_per_1000=0.02, list_usd_per_1000=0.02)
        with patch.object(adoption.official_scoring, "run", return_value=output) as score:
            pickup.continue_v16_scoring(RID, self.manifest, self.review)
            score.assert_called_once()
        state = pickup.load_state(RID)
        state["official_measurement"]["aggregates"]["jevbench"]["aggregate"]["cost"]["usd_per_1000"] = 0.03
        pickup.save_state(state)
        with patch.object(adoption.official_scoring, "run") as score:
            with self.assertRaisesRegex(pickup.measurement_dispatch.OperationalHold, "invalid_min_list_gpu_time_cost"):
                pickup.score_measurement(RID, self.job)
            score.assert_not_called()

    def test_stale_independent_acceptance_keeps_order_waiting(self):
        write(self.review, {**self.peer, "binding_sha256": "0" * 64})
        with self.assertRaisesRegex(ValueError, "acceptance missing or stale"):
            pickup.continue_v16_scoring(RID, self.manifest, self.review)
        self.assertEqual(pickup.load_state(RID), self.initial_state)

    def test_independent_hold_keeps_order_waiting_even_with_exact_binding(self):
        write(self.review, {**self.peer, "verdict": "HOLD"})
        with patch.object(adoption.official_scoring, "run") as score:
            with self.assertRaisesRegex(ValueError, "acceptance missing or stale"):
                pickup.continue_v16_scoring(RID, self.manifest, self.review)
            score.assert_not_called()
        self.assertEqual(pickup.load_state(RID), self.initial_state)

    def test_changed_gold_membership_is_refused(self):
        final = json.loads(self.manifest.read_text())
        files = final["profiles"]["jevbench"]["files"]
        replacement = self.root / "replacement-gold.jsonl"
        gold = Path(files["gold.jsonl"]["path"]).read_text()
        replacement.write_text(gold.replace("synthetic-1499", "synthetic-new"))
        files["gold.jsonl"] = pin(replacement)
        write(self.manifest, final)
        with self.assertRaisesRegex(ValueError, "changed original gold, membership or scorer"):
            pickup.continue_v16_scoring(RID, self.manifest, self.review)
        self.assertEqual(pickup.load_state(RID), self.initial_state)

    def test_paid_offer_cannot_replace_the_admitted_scoring_manifest(self):
        admitted = self.initial_state["source_review_gate"]["source_pins"]["official_methods"]
        self.assertNotEqual(self.binding["scoring_manifest"]["sha256"],
                            admitted["manifest_sha256"])
        self.row["ranked_checkout_offer"] = {"id": "a" * 64}
        with patch.object(adoption.official_scoring, "run") as score:
            with self.assertRaisesRegex(pickup.PickupError, "requires the bound"):
                pickup.continue_v16_scoring(RID, self.manifest, self.review)
            continuation = {"binding": self.binding, "independent_review": pin(self.review)}
            with self.assertRaisesRegex(pickup.PickupError, "requires the bound"):
                pickup.score_measurement(RID, self.job, continuation=continuation)
            score.assert_not_called()
        self.assertEqual(pickup.load_state(RID), self.initial_state)

    def test_mutated_raw_and_rewritten_receipt_are_refused(self):
        self.raw.write_text("changed synthetic original")
        with self.assertRaisesRegex(ValueError, "exact host generation receipt"):
            pickup.continue_v16_scoring(RID, self.manifest, self.review)
        receipt_path = Path(self.receipt["path"])
        receipt = json.loads(receipt_path.read_text())
        write(receipt_path, {**receipt, "raw_sha256": pin(self.raw)["sha256"]})
        with self.assertRaisesRegex(ValueError, "requires the adopted host receipt"):
            pickup.continue_v16_scoring(RID, self.manifest, self.review)
        self.assertEqual(pickup.load_state(RID), self.initial_state)

    def test_commit_refuses_state_change_during_scoring(self):
        def finish_after_operator_change(*args, **kwargs):
            state = pickup.load_state(RID)
            state["operational_hold"]["reason"] = "fixture_owner_pause"
            pickup.save_state(state)
            return self.adapter_output()

        with patch.object(adoption.official_scoring, "run", side_effect=finish_after_operator_change):
            with self.assertRaisesRegex(pickup.PickupError, "not waiting at the v1.6 scoring step"):
                pickup.continue_v16_scoring(RID, self.manifest, self.review)
        state = pickup.load_state(RID)
        self.assertEqual(state["operational_hold"]["reason"], "fixture_owner_pause")
        self.assertNotIn("v16_scoring_continuation", state)
        self.assertFalse((self.job / "results/OFFICIAL-SCORES.json").exists())

    def test_commit_rechecks_the_adopted_raw_copy_after_scoring(self):
        raw_copy = self.job / adoption.raw_paths({"generation": GENERATION})["jevbench"]

        def finish_after_copy_change(*args, **kwargs):
            raw_copy.write_text("changed synthetic adopted copy")
            return self.adapter_output()

        with patch.object(adoption.official_scoring, "run", side_effect=finish_after_copy_change):
            with self.assertRaisesRegex(pickup.PickupError, "scoring inputs changed before commit"):
                pickup.continue_v16_scoring(RID, self.manifest, self.review)
        self.assertEqual(pickup.load_state(RID), self.initial_state)
        self.assertFalse((self.job / "results/OFFICIAL-SCORES.json").exists())
