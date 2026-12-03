"""Synthetic host-adoption checks: no pods, production DB, protected rows or mail."""
import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import autopickup as ap
import v16_adoption as adoption


class AdoptionTests(unittest.TestCase):
    def test_absent_is_legacy_but_rejected_record_never_falls_back(self):
        self.assertIsNone(adoption.selected(Path('/unused'), {}))
        with patch.object(adoption.v16_profiles, 'accepted', side_effect=ValueError('rejected')):
            with self.assertRaises(ValueError):
                adoption.selected(Path('/unused'), {'v16_profile_admission': {'verdict': 'HOLD'}})

    def test_adoption_keeps_old_raw_and_rejects_mixed_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); job = root/'job'; job.mkdir()
            source = root/'measurements/job/fresh/jevbench'; source.mkdir(parents=True)
            raw = source/'raw.jsonl'; raw.write_text('synthetic\n')
            receipt = dict(pins={'manifest':'fresh'}, rows=1500,
                           raw_sha256=hashlib.sha256(raw.read_bytes()).hexdigest())
            (source/'receipt.json').write_text(json.dumps(receipt))
            old = job/'results/raw/jevbench.jsonl'; old.parent.mkdir(parents=True); old.write_text('old\n')
            package = ({'generation':'fresh'}, receipt['pins'], {})
            with patch.object(adoption.v16_profiles, 'STATE_ROOT', root):
                adopted, _ = adoption.adopt_raw(job, package)
                self.assertEqual(adopted, receipt)
                self.assertEqual(old.read_text(), 'old\n')
                self.assertEqual((job/adoption.raw_paths(package[0])['jevbench']).read_text(), 'synthetic\n')
                receipt['pins'] = {'manifest':'legacy'}
                (source/'receipt.json').write_text(json.dumps(receipt))
                with self.assertRaises(ValueError): adoption.adopt_raw(job, package)

    def test_measurement_plan_adopts_but_never_scores_or_rerents(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); job=root/'order'; job.mkdir()
            receipt=root/'measurements/order/fresh/jevbench/receipt.json'
            receipt.parent.mkdir(parents=True); receipt.write_text('{}')
            state={'official_measurement': {'inputs': {'legacy':True}}}
            package=({'generation':'fresh'}, {}, {})
            with patch.object(ap, 'STATE_ROOT', root), \
                 patch.object(ap, 'validate_review_gate'), \
                 patch.object(ap, 'load_state', return_value=state), \
                 patch.object(ap, 'save_state') as save, \
                 patch.object(ap, 'update_row') as update, \
                 patch.object(ap, 'set_operational_hold') as hold, \
                 patch.object(ap, 'score_measurement') as score, \
                 patch.object(adoption, 'selected', return_value=package), \
                 patch.object(adoption, 'adopt_raw', return_value=({'raw_sha256':'fresh'}, None)), \
                 patch.object(adoption, 'baseline_complete', return_value=False), \
                 patch.object(adoption.v16_profiles, 'measure') as measure:
                self.assertEqual(ap.evaluate_v16_generation('order', job, {}), 0)
                measure.assert_not_called(); score.assert_not_called()
                self.assertFalse(any("evaluation_status='running'" == call.args[1] for call in update.call_args_list))
                self.assertEqual(state['v16_host_measurements']['fresh']['jevbench']['raw_sha256'], 'fresh')
                hold.assert_called_once_with(state, 'v16_completed_cohort_baseline_required', transient=False)
                self.assertEqual(state['official_measurement']['inputs'], {'legacy':True})
                save.assert_called_once()

    def test_completed_generation_scores_then_holds_legacy_renderer(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); job=root/'order'; job.mkdir()
            state={}; package=({'generation':'fresh'}, {}, {})
            with patch.object(ap, 'STATE_ROOT', root), patch.object(ap,'validate_review_gate'), \
                 patch.object(ap,'load_state',return_value=state), patch.object(ap,'save_state'), \
                 patch.object(ap,'update_row'), patch.object(ap,'set_operational_hold') as hold, \
                 patch.object(ap,'score_measurement') as score, \
                 patch.object(adoption,'selected',return_value=package), \
                 patch.object(adoption,'adopt_raw',return_value=({}, None)), \
                 patch.object(adoption,'baseline_complete',return_value=True), \
                 patch.object(adoption.v16_profiles,'measure') as measure:
                ap.evaluate_v16_generation('order',job,{})
                measure.assert_called_once_with(job); score.assert_called_once_with('order',job)
                hold.assert_called_once_with(state,'v16_cohort_public_release_required',transient=False)

    def test_failed_paid_deadline_cas_never_measures_or_changes_counters(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); job=root/'order'; job.mkdir()
            state={'stage_attempts':{'preparation':2},'official_measurement':{'legacy':True}}
            package=({'generation':'fresh'}, {}, {})
            with patch.object(ap,'STATE_ROOT',root), patch.object(ap,'validate_review_gate'), \
                 patch.object(ap,'load_state',return_value=state), patch.object(ap,'save_state'), \
                 patch.object(ap,'update_row',return_value=False) as update, \
                 patch.object(ap,'set_operational_hold'), \
                 patch.object(adoption,'selected',return_value=package), \
                 patch.object(adoption,'adopt_raw') as adopt, \
                 patch.object(adoption.v16_profiles,'measure') as measure:
                with self.assertRaises(ap.PickupError): ap.evaluate_v16_generation('order',job,{})
                measure.assert_not_called(); adopt.assert_not_called()
                cas=update.call_args_list[0]
                self.assertEqual(cas.args[1],"evaluation_status='running'")
                for clause in ("status IN ('paid','review_passed')", "evaluation_status IN ('starting','failed')",
                               "customer_hold_started_at IS NULL", "paid_at IS NOT NULL", "interval '48 hours' > now()"):
                    self.assertIn(clause,cas.args[2])
                self.assertNotIn('evaluation_attempts',cas.args[1])
                self.assertEqual(state['stage_attempts'],{'preparation':2})
                self.assertEqual(state['official_measurement'],{'legacy':True})

    def test_raw_receipt_binding_uses_generation_and_refuses_conflicting_hash(self):
        paths={'jevbench':'results/raw/fresh/jevbench.jsonl'}
        self.assertEqual(ap.bind_raw_receipts({}, {'jevbench':'abc'}, paths), {paths['jevbench']:'abc'})
        with self.assertRaises(ap.PickupError):
            ap.bind_raw_receipts({paths['jevbench']:'old'}, {'jevbench':'abc'}, paths)

class MeasuredDeliveryHandoffTests(unittest.TestCase):
    def setUp(self):
        self.rid = '8613b59f-3f88-4aeb-a0b1-35a3d6801c23'
        self.now = datetime(2026, 12, 1, 9, tzinfo=timezone.utc)
        self.row = {'id': self.rid, 'status': 'paid', 'stripe_mode': 'live', 'synthetic_test': False,
                    'paid_at': (self.now - timedelta(hours=4)).isoformat(), 'evaluation_status': 'pending',
                    'release_status': 'not_due', 'email': 'fixture@example.com'}
        self.score = {'request_id': self.rid, 'verdict': 'PASS', 'inputs': {'generation': 'fresh'},
                      'scores': {'jevbench': 76.34}}
        self.state = {
            'id': self.rid, 'official_measurement': self.score, 'v16_official_measurements': {'fresh': self.score},
            'v16_profile_admission': {'verdict': 'ACCEPTED', 'receipt_sha256': 'admitted'},
            'operational_hold': {'reason': 'v16_cohort_public_release_required', 'transient': False},
            'steps': {'operational_handoff': {'status': 'done'}},
        }
        self.effects = Mock(spec=ap.Effects)
        self.effects.last_board_entry = 101
        self.effects.board.return_value = True
        for name, options in (
            ('save_state', {}), ('wake_owner', {'return_value': 'fastlane-test-owner'}),
            ('ensure_native_owner', {'return_value': False}), ('alert', {}), ('post_gpu_capacity_handoff_once', {}),
        ):
            target = patch.object(ap, name, **options)
            self.addCleanup(target.stop)
            target.start()

    def test_scored_order_wakes_delivery_owner_once_with_release_still_pending(self):
        ap.manage_evaluation(self.row, self.state, self.effects, self.now)
        ap.manage_evaluation(self.row, self.state, self.effects, self.now + timedelta(minutes=1))
        self.effects.board.assert_called_once()
        message, owner = self.effects.board.call_args.args
        self.assertEqual(owner, 'fastlane-test-owner')
        self.assertEqual(self.effects.board.call_args.kwargs, {'thread': ap.BOARD_HANDOFF_THREAD})
        self.assertIn('Independently recompute', message)
        self.assertIn('approved transactional result path', message)
        self.assertIn('advance the release in parallel', message)
        self.assertIn('results/OFFICIAL-SCORES.json', message)
        self.assertNotIn('fixture@example.com', message)
        self.assertNotIn('76.34', message)
        self.effects.mail.assert_not_called()
        ap.ensure_native_owner.assert_not_called()
        ap.alert.assert_not_called()
        self.assertEqual(self.state['steps']['v16_measured_delivery_handoff']['entry'], 101)

    def test_paid_ranked_offer_reaches_export_and_release_planning(self):
        offer = {"id": "a" * 64, "comparisonDate": "2026-12-10", "expiresAt": 1796155200}
        row = {**self.row, "benchmarks": ["jevbench"], "access_type": "open_weights",
               "visibility": "public", "ranked_checkout_offer": {**offer, "extra": "never exported"}}
        self.assertIn("to_jsonb(r)->'ranked_checkout_offer'", ap.row_json_sql())
        self.assertEqual(json.loads(ap.request_data_json(row))["ranked_checkout_offer"], offer)
        with tempfile.TemporaryDirectory() as tmp, patch.object(ap, "SHARE_ROOT", Path(__file__).parent):
            job_dir = Path(tmp) / "order"
            ap.write_job_files(row, job_dir)
            self.assertEqual(json.loads((job_dir / "request.json").read_text())["ranked_checkout_offer"], offer)
            self.assertIn("server-recorded offer ID", (job_dir / "PROMPT.md").read_text())
        self.assertTrue(ap.handoff_v16_measured_delivery(row, self.state, self.effects, self.now))
        message, _ = self.effects.board.call_args.args
        self.assertIn("comparison date 2026-12-10 UTC", message)
        self.assertIn(offer["id"], message)
        self.assertIn(ap.deadline_for(row).isoformat(), message)
        self.assertNotIn("never exported", message)

    def test_legacy_and_image_exports_do_not_acquire_ranked_terms(self):
        offer = {"id": "a" * 64, "comparisonDate": "2026-12-10", "expiresAt": 1796155200}
        text = {**self.row, "benchmarks": ["jevbench"], "access_type": "open_weights", "visibility": "public"}
        for row in (text, {**text, "benchmarks": ["imagejevbench"], "ranked_checkout_offer": offer},
                    {**text, "ranked_checkout_offer": {**offer, "comparisonDate": "2026-02-31"}}):
            with self.subTest(row=row):
                self.assertNotIn("ranked_checkout_offer", json.loads(ap.request_data_json(row)))

    def test_cr931_api_endpoint_scores_only_offer_needs_the_api_flag(self):
        offer = {"id": "b" * 64, "mode": "scores_only", "expiresAt": 1796155200}
        api = {**self.row, "benchmarks": ["jevbench"], "access_type": "api_endpoint", "visibility": "public"}
        exported = json.loads(ap.request_data_json({**api, "ranked_checkout_offer": {**offer, "apiEndpoints": True}}))
        self.assertEqual(exported["scores_only_checkout_offer"], offer)
        ranked = {"id": "a" * 64, "comparisonDate": "2026-12-10", "expiresAt": 1796155200, "apiEndpoints": True}
        for bad in ({**offer}, {**offer, "apiEndpoints": "true"}, {**offer, "apiEndpoints": 1}, ranked):
            with self.subTest(offer=bad):
                data = json.loads(ap.request_data_json({**api, "ranked_checkout_offer": bad}))
                self.assertNotIn("scores_only_checkout_offer", data)
                self.assertNotIn("ranked_checkout_offer", data)
        weights = {**api, "access_type": "open_weights", "ranked_checkout_offer": offer}
        self.assertEqual(json.loads(ap.request_data_json(weights))["scores_only_checkout_offer"], offer)

    def test_cr931_release_plan_accepts_api_endpoint_only_for_scores_only(self):
        import ranked_release_plan as rrp
        offer_id = "b" * 64
        binding = {"mode": "scores_only", "expiresAt": 1796155200, "drawRelease": "v1.6-regular-20261203",
                   "scoringProfileSha256": "c" * 64, "drawFreezeSha256": "d" * 64,
                   "scoringEligibilityReceiptSha256": "e" * 64, "synthetic": False}
        request = {"id": "r1", "benchmarks": ["jevbench"], "access_type": "api_endpoint", "visibility": "public",
                   "scores_only_checkout_offer": {"id": offer_id, "mode": "scores_only", "expiresAt": 1796155200}}
        plan = rrp.text_release_plan(request, {offer_id: binding}, "2026-12-06T00:00:00+00:00")
        self.assertEqual((plan["mode"], plan["drawRelease"]), ("scores_only", "v1.6-regular-20261203"))
        ranked = {"id": "r2", "benchmarks": ["jevbench"], "access_type": "api_endpoint", "visibility": "public",
                  "ranked_checkout_offer": {"id": offer_id, "comparisonDate": "2026-12-10", "expiresAt": 1796155200}}
        for bad in (ranked, {**request, "visibility": "private"}, {**request, "access_type": "other"}):
            with self.subTest(request=bad):
                with self.assertRaises(ValueError):
                    rrp.text_release_plan(bad, {offer_id: {**binding, "mode": "ranked", "comparisonDate": "2026-12-10"}}
                                          if "ranked_checkout_offer" in bad else {offer_id: binding},
                                          "2026-12-06T00:00:00+00:00")

    def test_stale_generation_and_ineligible_orders_never_get_a_delivery_handoff(self):
        for updates in ({'result_delivered_at': self.now}, {'refund_decision': 'approved'},
                        {'customer_hold_started_at': self.now}, {'synthetic_test': True}, {'stripe_mode': 'test'}):
            with self.subTest(updates=updates):
                row = {**self.row, **updates}
                self.assertFalse(ap.handoff_v16_measured_delivery(row, self.state, self.effects, self.now))
        self.state['v16_profile_admission']['generation'] = 'another-generation'
        self.assertFalse(ap.handoff_v16_measured_delivery(self.row, self.state, self.effects, self.now))
        self.effects.board.assert_not_called()

    def test_orders_without_a_wakeable_owner_go_directly_to_sla(self):
        ap.wake_owner.return_value = ap.WAKE_FALLBACK
        ap.manage_evaluation(self.row, self.state, self.effects, self.now)
        self.assertEqual(self.effects.board.call_args.args[1], ap.PAID_RESULT_FALLBACK_OWNER)

    def test_unavailable_board_retries_then_keeps_normal_escalation(self):
        self.effects.board.side_effect = [OSError('unavailable'), False, False]
        for minutes in (0, 1, 5, 15):
            ap.manage_evaluation(self.row, self.state, self.effects, self.now + timedelta(minutes=minutes))
        self.assertEqual(self.effects.board.call_count, 3)
        self.assertEqual(self.state['steps']['v16_measured_delivery_handoff']['status'], 'exhausted')
        ap.alert.assert_called_once()
        self.effects.mail.assert_not_called()


if __name__ == '__main__': unittest.main()
