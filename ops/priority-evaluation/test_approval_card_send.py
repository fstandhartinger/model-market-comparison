"""Approval cards reach notify with their own exact buttons; Telegram and the board are mocked."""
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timezone
import importlib.machinery
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import types
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import refund_approval as rf  # noqa: E402
import refusal_approval as ra  # noqa: E402
import sla_decision as sd  # noqa: E402

ROW = {'id': '11111111-1111-4111-8111-111111111111', 'customer_name': 'Metask',
       'email': 'owner@example.com', 'model_name': 'metask-jev-rain-12B',
       'model_link': 'https://huggingface.co/Metask/metask-jev-rain-12B', 'amount_total': 4900,
       'paid_at': '2026-10-09T00:00:00+00:00', 'status': 'refund_due'}
NOTIFY = Path('/home/flori/bin/notify')
LOCAL_NOTIFY = NOTIFY.is_file() and NOTIFY.resolve().name == 'notify'
ORDER_A = ROW['id']
ORDER_B = '22222222-2222-4222-8222-222222222222'


def load_notify():
    sys.path.insert(0, str(NOTIFY.parent))
    loader = importlib.machinery.SourceFileLoader('notify_cli_cards', str(NOTIFY))
    spec = importlib.util.spec_from_loader('notify_cli_cards', loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


def done(args, returncode=0, stdout='', stderr=''):
    return subprocess.CompletedProcess(args, returncode, stdout, stderr)


def preview_caption(text, env, job_dir):
    args = [str(NOTIFY), 'now', '--florian-only', 'approval card regression test',
            '--ask', '720', '--allow-german', '--text-stdin', '--dry-run']
    stdout, stderr = io.StringIO(), io.StringIO()
    board = job_dir / 'agent-board'
    board.touch()
    with mock.patch.dict(os.environ, env):
        notifier = load_notify()
        # The merge gate uses a scratch cwd. Supply a fixture for the required reply-job lookup.
        with (
            mock.patch.object(notifier, 'asking_job_dir', return_value=str(job_dir)),
            mock.patch.object(notifier, 'BOARD', str(board)),
            mock.patch.object(notifier, 'DECISIONS', str(job_dir / 'DECISIONS.md')),
            mock.patch.object(sys, 'stdin', io.StringIO(text)),
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            code = notifier.run(args)
    return done(args, code, stdout.getvalue(), stderr.getvalue())


class FakeNotify:
    """Records notify/board calls; the preview answer is configurable per test."""

    def __init__(self, preview):
        self.preview, self.calls = preview, []

    def __call__(self, args, **kwargs):
        self.calls.append((args, kwargs))
        if args[0].endswith('agent-board'):
            return done(args)
        if '--dry-run' in args:
            return self.preview(args)
        return done(args, stdout='MESSAGE_ID=4242\n')


def card_senders(tmp):
    """(name, send(state, path)) for each approval card owner's real send function."""
    def refund(state, path):
        rf._send_card(state, path, rf.caption(ROW, 'operator_refusal', 'x'), 1000.0)

    def sla(state, path):
        sd._send_card(state, path, sd.caption(ROW, 'x'), 1000.0)

    def refusal(state, path):
        state.setdefault('draft', {'request_id': state['request_id'], 'to': ROW['email'], 'subject': 's', 'body': 'b'})
        ra.notify_card(state, path, 1000.0, 'refusal', row=ROW)
    return [('refund', refund), ('sla', sla), ('refusal', refusal)]


class ApprovalCardSend(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        patches = [mock.patch.object(ra, 'telegram_config', return_value=('token', 99)),
                   mock.patch.object(ra, 'card', lambda *a, **k: None),
                   mock.patch.object(ra, 'HOME', self.tmp),
                   mock.patch.dict(os.environ, {}, clear=False)]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        for key in ('FASTLANE_DB', 'FASTLANE_STATE_ROOT', 'NOTIFY_FREE_TEXT_ASK'):
            os.environ.pop(key, None)
        (self.tmp / 'DECISIONS.md').write_text('x')

    def run_send(self, send, fake, name, order=ROW['id']):
        path = self.tmp / f'{name}.json'
        state = {'request_id': order, 'notification': 'pending'}

        def inbox_or_fake(args, **kwargs):
            if args[0].endswith('agent-board') and 'inbox' in args:
                return subprocess.CompletedProcess(args, 0, b'No matching entries.', b'')
            return fake(args, **kwargs)
        with mock.patch.object(subprocess, 'run', side_effect=inbox_or_fake):
            send(state, path)
        return state, path

    def test_cards_opt_out_of_notify_buttons_and_send(self):
        for name, send in card_senders(self.tmp):
            with self.subTest(card=name):
                fake = FakeNotify(lambda a: done(a, stdout='[DRY RUN] would send to the private chat\n'))
                state, _ = self.run_send(send, fake, name)
                self.assertEqual(state['notification'], 'sent')
                self.assertEqual(state['message_id'], 4242)
                notify_calls = [c for c in fake.calls if c[0][0].endswith('notify')]
                self.assertEqual(len(notify_calls), 2)
                for args, kwargs in notify_calls:
                    self.assertEqual(kwargs['env']['NOTIFY_FREE_TEXT_ASK'], '1')
                    self.assertNotIn('--choices', args)  # the module attaches its own exact keyboard
                self.assertNotIn('preview_failures', state)

    def sent_topic(self, send, name, order):
        fake = FakeNotify(lambda a: done(a, stdout='[DRY RUN] would send to the private chat\n'))
        self.run_send(send, fake, name, order)
        topics = {args[args.index('--topic') + 1] for args, _ in fake.calls if args[0].endswith('notify')}
        self.assertEqual(len(topics), 1)  # preview and send carry the same key
        return topics.pop()

    def test_each_card_passes_a_stable_order_topic(self):
        expected = {'refund': 'refund', 'sla': 'sla40', 'refusal': 'refusal'}
        for name, send in card_senders(self.tmp):
            with self.subTest(card=name):
                topic = self.sent_topic(send, name, ORDER_A)
                self.assertEqual(topic, f'order:{ORDER_A}:{expected[name]}')
                self.assertEqual(self.sent_topic(send, name, ORDER_A), topic)
                self.assertNotEqual(self.sent_topic(send, name, ORDER_B), topic)
                self.assertLessEqual(len(topic), 80)  # notify cuts longer topics

    def test_change_request_has_its_own_topic(self):
        self.assertEqual(ra.order_topic(ORDER_A, 'change_request'), f'order:{ORDER_A}:change_request')
        with self.assertRaises(ValueError):
            ra.order_topic('not-a-uuid', 'refund')

    @unittest.skipUnless(LOCAL_NOTIFY, 'local Sandy notifier is unavailable')
    def test_real_notify_keeps_orders_apart_and_replaces_within_one_card_kind(self):
        notifier = load_notify()
        senders = dict(card_senders(self.tmp))
        refund_a = self.sent_topic(senders['refund'], 'refund', ORDER_A)
        refund_b = self.sent_topic(senders['refund'], 'refund', ORDER_B)
        sla_a = self.sent_topic(senders['sla'], 'sla', ORDER_A)
        base = self.tmp / 'notify'
        (base / 'cards').mkdir(parents=True)
        actions = {}
        reply_actions = types.SimpleNamespace(get_action=lambda mid: actions.get(mid),
                                              update=lambda mid, status: actions[mid].update(status=status))
        text = rf.caption(ROW, 'operator_refusal', 'x')  # word-identical for both orders, as in 9cde338c/d2b677de
        with mock.patch.object(notifier, 'BASE', str(base)), \
                mock.patch.object(notifier, 'LOG', str(base / 'log.jsonl')), \
                mock.patch.object(notifier, 'HUMAN_TODOS', str(base / 'todo.json')), \
                mock.patch.object(notifier, '_edit_card_text', return_value=True), \
                mock.patch.dict(sys.modules, {'notify_reply_actions': reply_actions}):
            todos = notifier.parse_human_todos(text, steps_optional=True)
            notifier.update_human_todo_feed('', new_todos=todos, message_id=1, source=rf.SOURCE, key=refund_a)
            self.assertIsNone(notifier.duplicate_human_todo(todos, '', rf.SOURCE, key=refund_b))
            self.assertIsNotNone(notifier.duplicate_human_todo(todos, '', rf.SOURCE, key=refund_a))

            def open_ask(mid, topic):
                (base / 'cards' / f'{mid}.json').write_text(json.dumps(
                    {'topic': topic, 'ask': True, 'ts': time.time(), 'text': 'status\nheadline'}))
                actions[mid] = {'status': 'waiting'}
            open_ask(1, sla_a)
            open_ask(2, refund_b)
            # The 48 h refund card of order A: neither order B's card nor A's open 40 h card loses its buttons.
            self.assertEqual(notifier.replace_older_asks('TG_BOT_TOKEN', refund_a, 3), [])
            open_ask(3, refund_a)
            # A newer refund card of the same order replaces the older one.
            self.assertEqual(notifier.replace_older_asks('TG_BOT_TOKEN', refund_a, 4), [3])
            self.assertEqual(actions[1]['status'], 'waiting')
            self.assertEqual(actions[2]['status'], 'waiting')
            self.assertEqual(actions[3]['status'], 'superseded')

    def expired_card(self, module, name, resolved=None):
        root = self.tmp / name
        root.mkdir()
        path = root / f"{ORDER_A}.json"
        state = {'request_id': ORDER_A, 'kind': 'sla_missed', 'history': [], 'card': 1, 'decision': 'expired',
                 'notification': 'sent', 'message_id': 41, 'chat_id': 99}
        if resolved is not None:
            state['resolved'] = resolved
        path.write_text(json.dumps(state))
        row = dict(ROW, stripe_mode='live', synthetic_test=False)
        effects = types.SimpleNamespace(dry_run=False)
        return lambda: module.advance(row, root, effects, 1000.0, 'x'), path

    def test_expired_card_is_replaced_only_after_its_action_is_closed(self):
        for name, module in (('refund', rf), ('sla', sd)):
            with self.subTest(card=name):
                step, path = self.expired_card(module, name)
                with mock.patch.object(module, '_send_card') as send, \
                        mock.patch.object(module, '_resolve_ask', side_effect=[False, True]) as resolve:
                    self.assertEqual(step(), 'pending')
                    send.assert_not_called()
                    self.assertEqual(json.loads(path.read_text())['card'], 1)  # the retry needs the old message id
                    self.assertEqual(step(), 'pending')
                self.assertEqual(resolve.call_count, 2)
                send.assert_called_once()
                state = json.loads(path.read_text())
                self.assertEqual(state['card'], 2)
                self.assertEqual(state['history'][0]['message_id'], 41)

    def test_card_whose_action_can_never_resolve_is_still_asked_again(self):
        # notify-resolve answers not_found once the open-action row is gone, as for card 19132.
        for name, module in (('refund', rf), ('sla', sd)):
            with self.subTest(card=name):
                step, path = self.expired_card(module, name)
                with mock.patch.object(module, '_send_card') as send, \
                        mock.patch.object(module, '_resolve_ask', return_value=False) as resolve:
                    for _ in range(ra.PREVIEW_ALERT_AFTER):
                        step()
                self.assertEqual(resolve.call_count, ra.PREVIEW_ALERT_AFTER)
                send.assert_called_once()
                self.assertEqual(json.loads(path.read_text())['card'], 2)

    def test_already_resolved_expired_card_is_asked_again_at_once(self):
        for name, module in (('refund', rf), ('sla', sd)):
            with self.subTest(card=name):
                step, path = self.expired_card(module, name, resolved=True)
                with mock.patch.object(module, '_send_card') as send, \
                        mock.patch.object(module, '_resolve_ask') as resolve:
                    step()
                resolve.assert_not_called()
                send.assert_called_once()

    def settle_calls(self, run):
        return [c.args[0] for c in run.call_args_list if c.args[0][1:2] == ['settle']]

    def test_settle_card_is_bounded_and_stops_once_settled(self):
        # board #41061 point 4: notify-resolve closes only the todo; the card itself must stop saying DU BIST DRAN
        path = self.tmp / 'settle.json'
        state = {'message_id': 41}
        with mock.patch.object(subprocess, 'run', return_value=done([], 3)) as run:
            for _ in range(ra.PREVIEW_ALERT_AFTER + 2):
                ra.settle_card(state, path, 'The buttons expired unanswered; nothing was refunded.', 'src')
        self.assertEqual(run.call_count, ra.PREVIEW_ALERT_AFTER)  # a refused settle is not retried forever
        self.assertFalse(state['settled'])
        self.assertEqual(run.call_args.args[0][1:], ['settle', '41', 'The buttons expired unanswered; nothing was '
                                                     'refunded.', '--by', 'src', '--drop-buttons'])
        state = {'message_id': 42}
        with mock.patch.object(subprocess, 'run', return_value=done([])) as run:
            ra.settle_card(state, path, 'reason', 'src')
            ra.settle_card(state, path, 'reason', 'src')
        run.assert_called_once()
        self.assertTrue(json.loads(path.read_text())['settled'])
        os.environ['FASTLANE_STATE_ROOT'] = str(self.tmp)
        with mock.patch.object(subprocess, 'run') as run:
            ra.settle_card({'message_id': 43}, path, 'reason', 'src')
        run.assert_not_called()  # fixtures never edit a Telegram card

    def test_expired_card_is_settled_before_the_reask(self):
        for name, module in (('refund', rf), ('sla', sd)):
            with self.subTest(card=name):
                step, path = self.expired_card(module, name, resolved=True)
                with mock.patch.object(module, '_send_card'), \
                        mock.patch.object(subprocess, 'run', return_value=done([])) as run:
                    step()
                calls = self.settle_calls(run)
                self.assertEqual(len(calls), 1)
                self.assertEqual(calls[0][2:4], ['41', module.SETTLED['expired']])
                self.assertEqual(json.loads(path.read_text())['card'], 2)

    def test_card_is_settled_when_its_window_ends_or_a_tap_is_recorded(self):
        for name, module, tap in (('refund', rf, 'refund_key'), ('sla', sd, 'delay_key')):
            for decision in ('expired', tap):
                with self.subTest(card=name, decision=decision):
                    root = self.tmp / f'{name}-{decision}'
                    root.mkdir()
                    path = root / f"{ORDER_A}.json"
                    state = {'request_id': ORDER_A, 'kind': 'sla_missed', 'history': [], 'card': 1,
                             **module._new_card(0), 'notification': 'sent', 'message_id': 41, 'chat_id': 99,
                             'buttons_attached': True, 'created_at': 0, 'expires_at': 500}
                    path.write_text(json.dumps(state))
                    rows = [] if decision == 'expired' else [(7, 99, 41, 99, 100, state[tap])]
                    row = dict(ROW, stripe_mode='live', synthetic_test=False)
                    with mock.patch.object(ra, 'callback_rows', return_value=rows), \
                            mock.patch.object(module, '_attach'), \
                            mock.patch.object(module, '_resolve_ask', return_value=True), \
                            mock.patch.object(ra, 'close_durable_reply_action', return_value=True), \
                            mock.patch.object(subprocess, 'run', return_value=done([])) as run:
                        module.advance(row, root, types.SimpleNamespace(dry_run=False), 1000.0, 'x')
                    recorded = json.loads(path.read_text())
                    calls = self.settle_calls(run)
                    self.assertEqual(len(calls), 1)
                    self.assertEqual(calls[0][3], module.SETTLED[recorded['decision']])
                    self.assertTrue(recorded['settled'])

    def test_refused_preview_is_recorded_and_alerted_once(self):
        rejection = 'notify: decision cards need buttons: add --choices with 2-5 options'
        for name, send in card_senders(self.tmp):
            with self.subTest(card=name):
                fake = FakeNotify(lambda a: done(a, 2, stderr=rejection + '\n'))
                path = self.tmp / f'{name}-refused.json'
                state = {'request_id': ORDER_A, 'notification': 'pending'}

                def inbox_or_fake(args, **kwargs):
                    if args[0].endswith('agent-board') and 'inbox' in args:
                        return subprocess.CompletedProcess(args, 0, b'No matching entries.', b'')
                    return fake(args, **kwargs)
                with mock.patch.object(subprocess, 'run', side_effect=inbox_or_fake), \
                        mock.patch('sys.stderr'):
                    for _ in range(ra.PREVIEW_ALERT_AFTER + 3):
                        send(state, path)
                self.assertEqual(state['notification'], 'pending')
                self.assertEqual(state['preview_failures'], ra.PREVIEW_ALERT_AFTER + 3)
                self.assertIn('decision cards need buttons', state['preview_error'])
                self.assertTrue(state['preview_alerted'])
                posts = [c for c in fake.calls if c[0][0].endswith('agent-board') and 'post' in c[0]]
                self.assertEqual(len(posts), 1)
                self.assertNotIn('--to', posts[0][0])  # the pickup's own inbox gates refusal cards
                self.assertNotIn('@', posts[0][1]['input'])
                self.assertIn('decision cards need buttons', posts[0][1]['input'])

                fake.preview = lambda a: done(a, stdout='[DRY RUN] would send to the private chat\n')
                with mock.patch.object(subprocess, 'run', side_effect=inbox_or_fake):
                    send(state, path)
                self.assertEqual(state['notification'], 'sent')
                for key in ('preview_failures', 'preview_error', 'preview_alerted'):
                    self.assertNotIn(key, state)

    def test_capped_preview_records_the_verdict_not_the_card(self):
        capped = ('[DRY RUN] --florian-only override would be logged: reason\n'
                  '[DRY RUN] global immediate limit reached; message would be queued:\n\n'
                  '🧑 DU BIST DRAN\nWorum geht\'s: Fast-lane for owner@example.com\n')
        path = self.tmp / 'capped.json'
        state = {}
        with mock.patch.object(subprocess, 'run', side_effect=AssertionError('no board post yet')), \
                mock.patch('sys.stderr'):
            ra.preview_failed(state, path, done([], stdout=capped), 'test')
        self.assertEqual(state['preview_error'],
                         'exit 0: [DRY RUN] global immediate limit reached; message would be queued:')
        self.assertNotIn('example.com', path.read_text())

    def test_preview_error_keeps_the_refusal_not_a_warning(self):
        # 580d6afe (31 Oct): a repeat-lint warning printed first hid notify's card v2 refusal for 20 cycles.
        stderr = ('repeat-lint warning (long-window): "in 12 hours" is a 12 h window\n'
                  'notify: card v2 refused (not sent): headline is 126 characters; keep it at most 120\n'
                  'READY FIX (copy this line):\n')
        path = self.tmp / 'warned.json'
        state = {}
        with mock.patch('sys.stderr'):
            ra.preview_failed(state, path, done([], 2, stderr=stderr), 'test')
        self.assertTrue(state['preview_error'].startswith('exit 2: notify: card v2 refused'))

    @unittest.skipUnless(LOCAL_NOTIFY, 'local Sandy notifier is unavailable')
    def test_real_notify_accepts_every_approval_caption(self):
        rows = [ROW,
                # 580d6afe shape: email only, pinned HF tree link (card v2 headline was 126 characters).
                dict(ROW, customer_name=None, email='chenyuwang166@gmail.com', model_name='MetaDecision-31B-Rain',
                     model_link='https://huggingface.co/MeTask-Rain/MetaDecision-31B-Rain/tree/' + '0' * 40,
                     amount_total=9900),
                dict(ROW, customer_name=None, email='gabriel.keith@example-company.com', model_link='',
                     model_name='HS1 0.1.2 (Hyland, Gemma-4-26B-A4B-it + LoRA, option-letter logprob readout, FP8)'),
                dict(ROW, customer_name=None, email='x' * 120 + '@example.com', model_name='Model ' * 60,
                     amount_total=None)]
        captions = []
        for row in rows:
            cards = [rf.caption(row, kind, '2026-10-12 12:00 UTC') for kind in rf.REASONS]
            cards += [sd.caption(row, '2026-10-12 12:00 UTC')]
            # the card with an owner ETA is one character longer than the status-only card (CR-927 review)
            cards += [sd.caption(row, '2026-10-12 12:00 UTC', datetime(2026, 10, 13, 12, 0, tzinfo=timezone.utc),
                                 eta_planned=True)]
            cards += [ra.approval_caption(row, kind) for kind in ra.KINDS]
            # Without a known amount no EUR value exists; notify then only warns (money-eur).
            captions += [(text, row.get('amount_total') is not None) for text in cards]
        # notify's inbox freshness gate is not under test (the caller's inbox decides it, not the card text);
        # NOTIFY_OUTBOX_REPLAY skips only that gate, every card lint still runs.
        env = {'NOTIFY_SOURCE': 'fastlane-refund-approval', 'AGENT_BOARD_NAME': 'approval-card-test',
               'NOTIFY_BASE_DIR': str(self.tmp / 'notify'),  # use a fixture ledger for pacing and deduplication
               'NOTIFY_OUTBOX_REPLAY': '1', 'NOTIFY_QUIET_BYPASS': '1',  # Florian's quiet mode is not under test
               **ra.CALLER_BUTTONS_ENV}
        for text, strict in captions:
            with self.subTest(caption=text.splitlines()[1]):
                result = preview_caption(text, env, self.tmp)
                self.assertEqual(result.returncode, 0, result.stderr)
                # A reached global immediate limit only changes routing (board #28 instead of Telegram), not
                # whether the caption passed every card lint; the live counter must not decide this test.
                self.assertRegex(result.stdout, r'\[DRY RUN\] (would send to the|this open human action already exists'
                                                r'|global immediate limit reached; message would be)')
                if 'Bei Erstattungswunsch zurückzahlen.' in text:
                    self.assertIn('Bei Erstattungswunsch zurückzahlen.', result.stdout)
                    self.assertIn('Zurückzahlen = zahlt', result.stdout)
                    self.assertNotIn('Zurückzahlen (empfohlen)', result.stdout)
                warnings = [l for l in result.stderr.splitlines() if l.startswith('repeat-lint')]
                if not strict:
                    warnings = [l for l in warnings if '(money-eur)' not in l]
                self.assertEqual(warnings, [])  # no window/EUR warnings either
                self.assertNotIn('card clarity warning', result.stderr)  # notify prints it for every sender that fails the lint
                self.assertNotIn('reformatted automatically', result.stdout + result.stderr)

if __name__ == '__main__':
    unittest.main()
