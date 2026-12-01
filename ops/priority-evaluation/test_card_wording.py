"""Card clarity regressions; all notification and persistence effects are mocked."""
import ast
import importlib.util
import importlib.machinery
from pathlib import Path
import sys
import unittest
from unittest import mock

sys.path.insert(0, '/home/flori/bin')  # notify imports its sibling helpers (card_footer, repeat_lint)

HERE = Path(__file__).resolve().parent
NOTIFY = Path('/home/flori/bin/notify')
LOCAL_NOTIFY = NOTIFY.is_file() and NOTIFY.resolve().name == 'notify'
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location('card_wording_controller_test', HERE / 'autopickup.py')
c = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = c
spec.loader.exec_module(c)

ROW = {'id': '11111111-1111-4111-8111-111111111111', 'customer_name': 'Metask',
       'email': 'owner@example.com', 'model_name': 'metask-jev-rain-12B',
       'model_link': 'https://huggingface.co/Metask/metask-jev-rain-12B',
       'paid_at': '2026-10-09T00:00:00+00:00'}


class CardWording(unittest.TestCase):
    def assert_card(self, card):
        lines = card.splitlines()
        self.assertTrue(lines[1].startswith("Worum geht's: "))
        self.assertIn('Metask', lines[1])
        self.assertIn(ROW['model_name'], lines[1])
        self.assertTrue(ROW['model_link'] in lines[1] or c.SITE + '/submit' in lines[1])
        self.assertNotIn(c.order_ref(ROW['id']), card)
        self.assertNotIn('STATE.md', card)
        self.assertNotIn('🧑 Für dich', card)
        self.assertIn('🤖 Agenten', card)
        self.assertLessEqual(len(lines[1].split(': ', 1)[1]), 220)

    def test_retired_method_explains_actual_blocker(self):
        card = c.rescue_card(ROW, 'official_method_retired_requires_admission')
        self.assert_card(card)
        self.assertIn('old test set is retired', card.lower())
        self.assertIn('replacement test set has not been approved', card)
        self.assertNotIn('official_method_retired_requires_admission', card)
        self.assertIn('Testset', c.hold_reason_label('official_method_retired_requires_admission', language='de'))

    def test_unknown_reason_never_leaks_exception_or_paths(self):
        card = c.rescue_card(ROW, 'internal_failure /private/path token=do-not-show')
        self.assert_card(card)
        self.assertNotIn('do-not-show', card)
        self.assertNotIn('/private', card)
        self.assertIn('investigate the cause', card)

    def test_operational_hold_preserves_key_and_board_contract(self):
        state = {'steps': {}, 'operational_hold': {'reason': 'official_method_retired_requires_admission'}}
        effects = mock.Mock()
        effects.board.return_value = False
        # CR-853: this hold now starts a native owner; the card below is the path when that owner does not cover it.
        with mock.patch.object(c, 'alert') as alert, mock.patch.object(c, 'ensure_native_owner', return_value=False):
            c.operational_escalate(ROW, state, effects, c.utcnow(),
                                  'official_method_retired_requires_admission', exhausted=False)
        self.assert_card(alert.call_args.kwargs['text'])
        self.assertTrue(alert.call_args.kwargs['urgent'])
        self.assertIn('official_method_retired_requires_admission', effects.board.call_args.args[0])
        self.assertEqual(state['operational_hold']['reason'], 'official_method_retired_requires_admission')

    def test_exhaustion_uses_clear_card(self):
        row = dict(ROW, status='paid', evaluation_status='exhausted')
        state = {'evaluation_exhausted': {'reason': 'private_error_detail'}}
        with mock.patch.object(c, 'alert') as alert:
            c.manage_evaluation(row, state, mock.Mock(), c.utcnow())
        card = alert.call_args.kwargs['text']
        self.assert_card(card)
        self.assertIn('automatic evaluation attempts failed', card.lower())
        self.assertNotIn('private_error_detail', card)

    def test_sla_card_identifies_customer_and_model(self):
        self.assert_card(c.sla_message(ROW, 36))
        self.assertIn('24 hours', c.sla_message(ROW, 24))

    def test_approval_headline_states_situation_and_decision(self):
        # CR-818 on top of CR-834: the headline names the situation before the question (German refund cards).
        row = dict(ROW, amount_total=4900)
        refund_situations = {
            'sla_missed': 'Kein Ergebnis 48 h nach Zahlung',
            'sla_48h_payment': 'kam erst nach der 48-h-Frist',
            'operator_refusal': 'zur Erstattung markiert',
            'source_review_failed': 'Die Quellcode-Prüfung hat',
        }
        self.assertEqual(refund_situations.keys(), c.refund_approval.REASONS.keys())
        for kind, situation in refund_situations.items():
            with self.subTest(kind=kind):
                headline = c.refund_approval.caption(row, kind, '10 Oct 12:00 UTC').splitlines()[1]
                self.assertTrue(headline.startswith("Worum geht's: "))
                about = headline.removeprefix("Worum geht's: ").split(' https://', 1)[0]
                self.assertIn(situation, about)
                self.assertTrue(about.endswith(': USD 49.00 (ca. EUR %s) zurückzahlen?' % c.eur_phrase(4900).split()[-1]))
                self.assertLessEqual(len(headline.removeprefix("Worum geht's: ")), 220)

        for kind, situation, decision in (
            ('refusal', 'failed', 'send the refusal email?'),
            ('change_request', 'has fixable problems', 'send the change-request email?'),
        ):
            with self.subTest(kind=kind):
                headline = c.refusal_approval.approval_caption(row, kind).splitlines()[1]
                self.assertTrue(headline.startswith("Worum geht's: Source review of model "))
                self.assertIn(f"{situation}: {decision}", headline)
                self.assertIn(row['model_name'], headline)

    def test_sla_refund_card_describes_the_on_request_promise(self):
        expected_labels = {
            'sla_missed': 'Zurückzahlen',
            'sla_48h_payment': 'Zurückzahlen',
            'operator_refusal': 'Zurückzahlen (empfohlen)',
            'source_review_failed': 'Zurückzahlen (empfohlen)',
        }
        for kind, label in expected_labels.items():
            with self.subTest(kind=kind):
                card = c.refund_approval.caption(ROW, kind, '10 Oct 12:00 UTC')
                self.assertIn(f'Effect: {label} =', card)
                keyboard = c.refund_approval._keyboard({'kind': kind, 'refund_key': 'refund', 'decline_key': 'decline'})
                self.assertEqual(keyboard, [[{'text': label, 'callback_data': 'refund'},
                                             {'text': 'Nicht zurückzahlen', 'callback_data': 'decline'}]])
                if label == 'Zurückzahlen':
                    self.assertIn('Volle Erstattung auf Anfrage', card)
                    self.assertIn('Bei Erstattungswunsch zurückzahlen.', card)
                    self.assertNotIn('Zurückzahlen (empfohlen)', card)

    @unittest.skipUnless(LOCAL_NOTIFY, 'local Sandy notifier is unavailable')
    def test_actual_notify_contract_and_compaction(self):
        loader = importlib.machinery.SourceFileLoader('actual_notify_card_test', '/home/flori/bin/notify')
        notify_spec = importlib.util.spec_from_loader(loader.name, loader)
        notify = importlib.util.module_from_spec(notify_spec)
        loader.exec_module(notify)
        row = dict(ROW, customer_name=None, email='metask.customer@example.com')
        for card, level in [(c.rescue_card(row, reason), 'urgent') for reason in c.HOLD_REASON_LABELS] + [
                (c.sla_message(row, 36), 'urgent'), (c.sla_message(row, 24), 'now')]:
            todos = notify.validate_format(card, level)
            self.assertEqual(notify.card_lint(card), [])
            compact = notify.compact_immediate(card, todos, 'card-wording-test', dry_run=True)
            self.assertLessEqual(len(compact), 500)
            self.assertEqual(notify.card_lint(compact), [])

    @unittest.skipUnless(LOCAL_NOTIFY, 'local Sandy notifier is unavailable')
    def test_every_operational_card_callsite_and_approval_caption(self):
        loader = importlib.machinery.SourceFileLoader('actual_notify_all_cards', '/home/flori/bin/notify')
        nspec = importlib.util.spec_from_loader(loader.name, loader)
        notify = importlib.util.module_from_spec(nspec)
        loader.exec_module(notify)
        tree = ast.parse((HERE / 'autopickup.py').read_text())
        checked = 0
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'agent_status_card':
                # Execute each actual call's presentation arguments with one synthetic order.
                status = ast.literal_eval(node.args[1])
                detail = ast.literal_eval(node.args[2])
                kwargs = {k.arg: ast.literal_eval(k.value) for k in node.keywords}
                card = c.agent_status_card(ROW, status, detail, **kwargs)
                level = 'urgent' if kwargs.get('urgent', True) else 'now'
                todos = notify.validate_format(card, level)
                self.assertEqual(notify.card_lint(card), [])
                short = notify.compact_immediate(card, todos, 'card-wording-test', dry_run=True)
                self.assertEqual(notify.card_lint(short), [])
                checked += 1
        self.assertEqual(checked, 20)
        for status, detail in [('is complete: the customer received the result', 'No X update was needed.'),
                               ('is complete: its ranking update is published on X',
                                'Posted from @airesearch12: https://x.com/airesearch12/status/123456789')]:
            card = c.completed_status_card(ROW, status, detail)
            todos = notify.validate_format(card, 'now')
            self.assertEqual(notify.card_lint(card), [])
            self.assertIn(detail, card)
            self.assertIn(ROW['model_name'], card)
            self.assertIn('Metask', card)
            notify.compact_immediate(card, todos, 'card-wording-test', dry_run=True)
        # Health card deliberately summarizes private details without exposing raw reason keys.
        health = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'health')
        assignment = next(n for n in ast.walk(health) if isinstance(n, ast.Assign)
                          and any(isinstance(t, ast.Name) and t.id == 'message' for t in n.targets))
        expr = ast.Expression(assignment.value)
        card = eval(compile(expr, '<health-card>', 'eval'), {'fresh': [1, 2]})
        notify.validate_format(card, 'now')
        self.assertEqual(notify.card_lint(card), [])
        for card in [c.refund_approval.caption(ROW, kind, '10 Oct 12:00 UTC')
                     for kind in c.refund_approval.REASONS] + [
                         c.sla_decision.caption(ROW, '10 Oct 12:00 UTC'),
                         c.refusal_approval.approval_caption(ROW, 'refusal'),
                         c.refusal_approval.approval_caption(ROW, 'change_request')]:
            todos = notify.validate_format(card, 'now', ask_minutes=960)
            self.assertEqual(notify.card_lint(card), [])
            self.assertEqual(notify.card_refusals(card, notify.STATUS_HUMAN), [])  # card v2 + repeat-lint
            short = notify.compact_immediate(card, todos, 'card-wording-test', dry_run=True)
            notify.validate_format(short, 'now', ask_minutes=960)
            self.assertEqual(notify.card_lint(short), [])

    @unittest.skipUnless(LOCAL_NOTIFY, 'local Sandy notifier is unavailable')
    def test_long_model_name_cards_pass_notify(self):
        # Urgent card q1792346705: an 83-character model name kept the context line at 222 characters even
        # with the short link, so the change-request approval card never reached Florian.
        loader = importlib.machinery.SourceFileLoader('actual_notify_long_name', '/home/flori/bin/notify')
        nspec = importlib.util.spec_from_loader(loader.name, loader)
        notify = importlib.util.module_from_spec(nspec)
        loader.exec_module(notify)
        long_name = 'HS1 0.1.2 (Hyland, Gemma-4-26B-A4B-it + LoRA, option-letter logprob readout, FP8)'
        for row in (dict(ROW, customer_name=None, email='gabriel.keith@example-company.com', model_link='',
                         model_name=long_name),
                    dict(ROW, customer_name=None, email='x' * 120 + '@example.com', model_name='Model ' * 60)):
            cards = [c.refusal_approval.approval_caption(row, 'refusal'),
                     c.refusal_approval.approval_caption(row, 'change_request')]
            for card in cards:
                self.assertLessEqual(len(card.splitlines()[1].split(': ', 1)[1]), 220)
                notify.validate_format(card, 'now', ask_minutes=960)
                self.assertEqual(notify.card_lint(card), [])
                self.assertEqual(notify.card_refusals(card, notify.STATUS_HUMAN), [])
            for reason in c.HOLD_REASON_LABELS:
                card = c.rescue_card(row, reason)
                self.assertLessEqual(len(card.splitlines()[1].split(': ', 1)[1]), 220)
                notify.validate_format(card, 'urgent')
        self.assertIn('model HS1 0.1.2 from ', c.refusal_approval.approval_caption(
            dict(ROW, customer_name=None, email='gabriel.keith@example-company.com', model_link='',
                 model_name=long_name), 'change_request'))

    def test_email_fallback_and_unsafe_link(self):
        row = dict(ROW, customer_name=None, model_link='https://host.invalid/model?token=secret')
        card = c.rescue_card(row, 'gpu_pod_capacity')
        self.assertIn('owner@example.com', card)
        self.assertNotIn('secret', card)
        self.assertIn(c.SITE + '/submit', card)


if __name__ == '__main__':
    unittest.main()
