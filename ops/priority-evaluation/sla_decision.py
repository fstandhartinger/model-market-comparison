"""Florian's SLA decision card. Host only; polled by the pickup cycle under its lock.

At SLA_DECISION_HOURS (36, was 40 until 22 Nov 2026) after payment (48-hour clock minus pauses) an open
order asks Florian once for an exact Telegram button: "Send delay note" (one fixed-template delay email to the
customer, with the valid owner ETA shown on the card, or a status update without an ETA if the owner has none),
"Refund in full" (identical to the refund card's approval) or "No action". A text reply, an
expired card or any other signal is never a decision. Built on the refund_approval.py
mechanism: exact callback keys, his private chat only, 24-hour expiry.

One card per order (N91): after "Send delay note" or "No action" the same card keeps exactly one live
"Refund in full" button (via editMessageReplyMarkup, caption untouched) until the card's own expires_at; an
exact later tap is the refund decision, once. Expiry removes the button and settles the card.

The persisted kind "sla_40h", the file names and the callback keys keep their historical "40" so live cards stay valid.

A card whose order leaves the SLA decision set for good (delivered, decided on the 48 h card, refunded, refused) is
closed by close_stray() from the pickup cycle; it never records a decision and reports an unread Refund tap to an agent.
"""
from __future__ import annotations

import fcntl
import json
import os
import re
import secrets
import subprocess
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path

import refusal_approval as ra

SOURCE = "fastlane-sla40-decision"
WINDOW = 24 * 3600
# Payment-clock hours after which the card asks Florian (DECISIONS fastlane-zero-wait-1122, 22 Nov 2026: 36 instead of
# 40, so the customer hears from us before a miss). The SQL in autopickup.sla_decision_rows and every card and
# handoff text read this one value.
SLA_DECISION_HOURS = 36
# DECISIONS 6 Nov 00:55Z, wps-order-114b6e41-customer-path-after-cleanup-failure-1106.
# The native owner + deputy handle the no-ETA note choice at 40h. The normal 48h
# refund card remains active; this mapping grants no contact/refund/run authority.
OWNER_MANAGED_40H = frozenset({
    "114b6e41-14c5-42b1-9a35-386ab83b62e9",
    "9d46b4ad-b7b2-4d02-beda-7a56db409848",
    "9aa6673b-f364-4a20-9fc4-899678189814",
    "2be2698b-dc43-42a1-8b8c-1fe228fd0d30",
    "0616c39d-e505-4365-b9e8-db157fc67539",
})


def owner_managed(row: dict) -> bool:
    return str(uuid.UUID(str(row["id"]))) in OWNER_MANAGED_40H


MAX_CARDS = 3  # an expired card is asked again at most twice; then the order waits for an operator
STATUS_ONLY = "status_only"
# Older pickup versions infer a promised +24 h date from a missing date. If code is rolled back while a
# status-only card is open, the expired marker makes the old sender hold it instead of adding a date.
STATUS_ONLY_RECORDED_ETA = "1970-01-01T00:00:00+00:00"


# the ↳ line on the card once its decision is recorded (notify settle, board #41061)
SETTLED = {"delay_note": "Du hast Verspätungsmail getippt; der Worker sendet die feste Verspätungsmail.",
           # the date on the card could not be sent any more at tap time (autopickup.hold_delay_note): nothing was mailed
           "delay_note_held": "Du hast Verspätungsmail getippt, aber ihr Termin war nicht mehr sendbar; es wurde nichts "
                              "gemailt. Ein Agent kümmert sich.",
           "refund": "Du hast Zurückzahlen getippt; der Refund-Worker zahlt den Betrag zurück.",
           "no_action": "Du hast Nichts tun getippt; es wurde nichts gesendet oder erstattet.",
           "expired": "Die Buttons sind unbeantwortet abgelaufen; es wurde nichts gesendet oder erstattet.",
           "superseded": "Die Bestellung hat sich nach deiner Wahl geändert; eine neue Karte fragt stattdessen nach der Rückzahlung.",
           # a card whose order left the SLA decision set for good without a decision on it (close_stray, re-review S1)
           "delivered": "Das Ergebnis wurde geliefert, darum ist diese Karte geschlossen; hier wurde nichts erstattet.",
           "decided_elsewhere": "Du hast auf der 48-h-Rückzahlungskarte entschieden; diese Karte ist geschlossen.",
           "order_changed": "Die Bestellung hat sich geändert; diese Karte ist geschlossen und hält nichts fest. Eine Rückzahlung bekommt eine eigene Karte.",
           "refund_tap_unapplied": "Du hast Zurückzahlen getippt, nachdem sich die Bestellung geändert hatte; "
                                   "es wurde nichts erstattet. Ein Agent kümmert sich."}
STRAY_REASONS = ("delivered", "decided_elsewhere", "order_changed")
CLOSEOUT_TRIES = 12  # close-out steps after a final decision are retried each cycle, at most this often (~1 h)


# Both delay templates (autopickup-delay-template.txt, autopickup-delay-status-template.txt) already offer the
# customer a full refund on reply; the card says so (Telegram #20790, 2 Dec 2026). The rendered card must stay
# <= 500 characters (notify card v2; test_approval_card_send checks it with the real CLI).
REFUND_OFFER = "mit Rückzahlungsangebot"


def caption(row: dict, deadline: str, delay_eta: datetime | None = None, *, eta_planned: bool = False) -> str:
    """Show the persisted plan. A preview without a plan looks up the current owner ETA."""
    if owner_managed(row):
        raise ValueError("40h decision is owner-managed; no generic ETA card")
    amount = row.get("amount_total")
    money = f"USD {int(amount) / 100:.2f}" if isinstance(amount, int) and not isinstance(amount, bool) else "den vollen Betrag"
    from autopickup import ETA_FORMAT, decision_context_line, eur_phrase, plan_delay_eta, utcnow
    eur = (eur_phrase(amount) or "").replace("about ", "ca. ")
    if delay_eta is None and not eta_planned:
        delay_eta = plan_delay_eta(row, utcnow())[0]
    delay_choice = (f"neuer Termin {delay_eta.strftime(ETA_FORMAT)}" if delay_eta is not None
                    else "Statusmail ohne neuen Termin")
    context = decision_context_line(row, f"Kein Ergebnis {SLA_DECISION_HOURS} h nach Zahlung für {{customer}}, {{model}}: "
                                         f"Verspätungsmail oder Rückzahlung{f' ({eur})' if eur else ''}?"
                                    ).replace(" für the customer,", " für den Kunden,")
    return (f"🧑 DU BIST DRAN\n{context}\n\n🧑 Für dich\n"
            "- Vorschlag: Verspätungsmail.\n"
            f"  Effect: Verspätungsmail (empfohlen) = {delay_choice} {REFUND_OFFER}, kostenlos. "
            f"Zurückzahlen = {money}, endgültig. Nichts tun = nichts geht raus.\n"
            f"  Why: Der Kunde wartet seit {SLA_DECISION_HOURS} h; die Frist endet {deadline}.\n"
            "  Steps:\n  1. Tippe Verspätungsmail, Zurückzahlen oder Nichts tun.\n"
            "  Time: 1 Minute. Die Buttons laufen nach 24 h ab, damit eine alte Karte nie handelt; "
            "eine Textantwort entscheidet nicht.")


def _parse_eta(value: object) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return parsed.astimezone(timezone.utc) if parsed.tzinfo else None


def card_delay_eta(root: Path, rid: str) -> tuple[datetime | None, str]:
    """Read the date bound to the card, or the explicit status-only plan. Preserve pre-ETA cards' existing fallback."""
    try:
        state = json.loads((root / f"{uuid.UUID(rid)}.json").read_text())
    except (OSError, ValueError):
        return None, "default"
    if not isinstance(state, dict):
        return None, "default"
    if state.get("delay_eta_source") == STATUS_ONLY:
        return None, STATUS_ONLY
    return _parse_eta(state.get("delay_eta")), "owner" if state.get("delay_eta_source") == "owner" else "default"


def open_card_eta(root: Path, rid: str, now: float, legacy: datetime) -> datetime | None:
    """The date the still-open card of this order names, else None. Open = sent (or possibly sent) and neither closed,
    nor expired, nor decided other than Send delay note (that decision mails or has mailed this very date). `legacy`
    is what a card without a stored date promised: deadline + 24 h. Caller holds the cycle lock."""
    try:
        state = json.loads((root / f"{uuid.UUID(rid)}.json").read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(state, dict) or state.get("kind") != "sla_40h" \
            or state.get("notification") not in ("attempted", "unknown", "sent") \
            or state.get("stray_closed") or state.get("late_closed") or state.get("superseded"):
        return None
    decision = state.get("decision")
    if decision is None:
        expires = state.get("expires_at")
        if isinstance(expires, (int, float)) and now > expires:
            return None  # the next cycle re-asks with a fresh card, which reads the owner ETA
    elif decision != "delay_note":
        return None
    if state.get("delay_eta_source") == STATUS_ONLY:
        return None
    return _parse_eta(state.get("delay_eta")) or legacy


def delay_held(root: Path, rid: str) -> dict | None:
    """The record that Florian's Send delay note tap was not mailed (see note_delay_held), else None."""
    try:
        state = json.loads((root / f"{uuid.UUID(rid)}.json").read_text())
    except (OSError, ValueError):
        return None
    held = state.get("delay_held") if isinstance(state, dict) else None
    return held if isinstance(held, dict) else None


def note_delay_held(root: Path, rid: str, why: str, eta_text: str, now: float) -> dict:
    """The caller refused to mail the recorded Send delay note: the date on the card could no longer be sent. Kept on
    the card (decision unchanged, so no other card or date appears) so the owner handoff survives a failed board post
    and the card's closing line says nothing was mailed. Returns the record; an earlier record is kept."""
    path = root / f"{uuid.UUID(rid)}.json"
    with path.with_suffix(".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(path.read_text())
        if not isinstance(state.get("delay_held"), dict):
            state["delay_held"] = {"why": why, "eta": eta_text, "at": int(now)}
            ra.atomic(path, state)
        return state["delay_held"]


def mark_delay_held_handoff_posted(root: Path, rid: str, now: float) -> None:
    path = root / f"{uuid.UUID(rid)}.json"
    with path.with_suffix(".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(path.read_text())
        if isinstance(state.get("delay_held"), dict) and not state["delay_held"].get("handoff_posted"):
            state["delay_held"]["handoff_posted"] = int(now)
            ra.atomic(path, state)


def _keyboard(state: dict) -> list:
    return [[{"text": "Verspätungsmail (empfohlen)", "callback_data": state["delay_key"]},
             {"text": "Zurückzahlen", "callback_data": state["refund_key"]},
             {"text": "Nichts tun", "callback_data": state["noaction_key"]}]]


def _late_keyboard(state: dict) -> list:
    return [[{"text": "Zurückzahlen", "callback_data": state["refund_key"]}]]


def _attach(state: dict, keyboard: list | None = None) -> None:
    token, chat = ra.telegram_config()
    if chat != state["chat_id"]:
        raise ValueError("approval chat changed")
    if keyboard is None:
        keyboard = _keyboard(state) if state.get("decision") is None else []
    payload = {"chat_id": chat, "message_id": state["message_id"], "reply_markup": {"inline_keyboard": keyboard}}
    request = urllib.request.Request(f"https://api.telegram.org/bot{token}/editMessageReplyMarkup",
                                     data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            if not json.load(response).get("ok"):
                raise ValueError("button attachment failed")
    except urllib.error.HTTPError as exc:
        if exc.code != 400 or b"message is not modified" not in exc.read(4096):
            raise ValueError("button attachment failed")
    except ValueError:
        raise
    except Exception:
        raise ValueError("button attachment failed") from None


def apply_callbacks(state: dict, rows, now: float) -> None:
    if state.get("decision"):
        return
    for update, chat, message, sender, received, data in rows:
        try:
            received = float(received)
        except (TypeError, ValueError):
            continue
        if (chat != state["chat_id"] or sender != state["chat_id"]
                or not state["created_at"] <= received <= min(now, state["expires_at"])):
            continue
        if data == state["delay_key"]:
            state.update(decision="delay_note", update_id=update, decided_at=received, tap_message_id=message)
            return
        if data == state["refund_key"]:
            state.update(decision="refund", update_id=update, decided_at=received, tap_message_id=message)
            return
        if data == state["noaction_key"]:
            state.update(decision="no_action", update_id=update, decided_at=received, tap_message_id=message)
            return
    if now > state["expires_at"]:
        state.update(decision="expired", decided_at=now)


def live_runtime() -> bool:
    """Test and scratch runs override the database or state root; they never reach Telegram."""
    return not (os.environ.get("FASTLANE_DB") or os.environ.get("FASTLANE_STATE_ROOT"))


def _send_card(state: dict, path: Path, text: str, now: float) -> None:
    if not live_runtime():
        return
    token, chat = ra.telegram_config()
    del token
    state["chat_id"] = chat
    command = [str(ra.HOME / "bin/notify"), "now", "--florian-only",
               "Florian's 4 Oct decision: every fast-lane SLA/refund step needs his explicit button.",
               "--topic", ra.order_topic(state["request_id"], "sla40"),
               "--ask", str(WINDOW // 60), "--allow-german", "--text-stdin"]  # CEO cards are German (AGENTS.md §2)
    reply_job_dir = str(ra.HOME / "jobs" / "fastlane-refusal-reply-guard-20260929")
    env = {**os.environ, "NOTIFY_SOURCE": SOURCE, "AGENT_BOARD_JOBDIR": reply_job_dir,
           "NOTIFY_REPLY_JOB_DIR": reply_job_dir, **ra.CALLER_BUTTONS_ENV}
    preview = subprocess.run(command + ["--dry-run"], input=text, text=True, capture_output=True,
                             timeout=45, env=env, check=False)
    if preview.returncode or "[DRY RUN] would send to the" not in preview.stdout:
        ra.preview_failed(state, path, preview, SOURCE)
        return  # cap/dedup: retry the preview next cycle
    ra.preview_passed(state)
    state.update(notification="attempted", created_at=int(now), expires_at=int(now) + WINDOW)
    ra.atomic(path, state)  # an unknown outcome is held, never blindly resent
    # notify's own Telegram uploads may take up to 180 s; a shorter kill leaves an unsent card "unknown".
    result = subprocess.run(command, input=text, text=True, capture_output=True,
                            timeout=180, env=env, check=False)
    match = re.search(r"MESSAGE_ID=(\d+)", result.stdout)
    if result.returncode or not match:
        state["notification"] = "unknown"
        ra.atomic(path, state)
        return
    state.update(notification="sent", message_id=int(match.group(1)))
    ra.atomic(path, state)


def _resolve_ask(state: dict, path: Path, decision: str) -> bool:
    receipt = path.with_name(f"{path.stem}.card{state.get('card', 1)}.completed.json")
    if not receipt.exists():
        ra.atomic(receipt, {"message_id": state["message_id"], "source": SOURCE, "action_completed": True,
                            "action": "completed" if decision in ("delay_note", "refund") else "declined",
                            "completed_at": datetime.now(timezone.utc).isoformat()})
    try:  # a hung or missing notify-resolve is a failed step (retried, bounded), never an escaping error (re-review N2)
        result = subprocess.run([str(ra.HOME / "bin/notify-resolve"), "--message-id", str(state["message_id"]),
                                 "--source", SOURCE, "--receipt", str(receipt)],
                                capture_output=True, timeout=20, check=False)
    except (OSError, subprocess.SubprocessError):
        return False
    return result.returncode == 0


def _new_card(cards: int) -> dict:
    return {"delay_key": "sla_" + secrets.token_hex(16) + "_delay",
            "refund_key": "sla_" + secrets.token_hex(16) + "_refund",
            "noaction_key": "sla_" + secrets.token_hex(16) + "_noaction",
            "notification": "pending", "card": cards + 1}


LATE_KEEP = ("delay_note", "no_action")  # decisions after which the Refund button stays live until expires_at


def _finish(state: dict, path: Path, decision: str) -> None:
    """Close the card for good: no buttons, reply action and ask resolved, settled line. Every step is idempotent;
    closeout_done records that all of them succeeded so a caller can retry a failed step (bounded by CLOSEOUT_TRIES)."""
    if decision == "delay_note" and isinstance(state.get("delay_held"), dict):
        decision = "delay_note_held"  # the recorded tap was not mailed: say so, and resolve the ask as declined
    if not state.get("buttons_removed"):
        try:
            _attach(state, [])
            state["buttons_removed"] = True
        except Exception:  # noqa: BLE001 - incl. telegram_config errors: a failed step, retried and bounded
            pass
    if not state.get("reply_action_resolved"):
        state["reply_action_resolved"] = ra.close_durable_reply_action(state)
        ra.atomic(path, state)
    if not state.get("resolved"):
        state["resolved"] = _resolve_ask(state, path, decision)
        ra.atomic(path, state)
    ra.settle_card(state, path, SETTLED[decision], SOURCE)
    state["closeout_tries"] = state.get("closeout_tries", 0) + 1
    state["closeout_done"] = bool(state.get("buttons_removed") and state.get("reply_action_resolved")
                                  and state.get("resolved") and state.get("settled"))
    ra.atomic(path, state)


def _closeout_pending(state: dict) -> bool:
    return not state.get("closeout_done") and state.get("closeout_tries", 0) < CLOSEOUT_TRIES


def close_superseded(root: Path, row: dict) -> bool:
    """The order left the open set (late delivery, refusal) while its SLA card still shows a live Refund button.
    The SLA sweep no longer polls that card, so a tap on it would be lost: close it, and let the 48 h refund card
    ask instead. Never records or applies a refund. Caller holds the cycle lock. Returns True if a card was closed."""
    path = root / f"{uuid.UUID(str(row['id']))}.json"
    if not path.exists():
        return False
    with path.with_suffix(".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(path.read_text())
        if state.get("decision") not in LATE_KEEP or state.get("late_refund") or state.get("late_closed"):
            return False
        state["late_closed"] = True
        state["superseded"] = True
        ra.atomic(path, state)
        if live_runtime():
            _finish(state, path, "superseded")
        return True


def retry_superseded(root: Path, row: dict) -> None:
    """Retry a failed close-out of a superseded SLA card (the SLA sweep no longer reaches it). Bounded by
    CLOSEOUT_TRIES; never records or applies a refund. Caller holds the cycle lock."""
    path = root / f"{uuid.UUID(str(row['id']))}.json"
    if not path.exists() or not live_runtime():
        return
    with path.with_suffix(".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(path.read_text())
        if state.get("superseded") and state.get("late_closed") and _closeout_pending(state):
            _finish(state, path, "superseded")


def stray_card_live(state: dict) -> bool:
    """A sent SLA card that still shows buttons or an open ask: never answered, or delay note / no action with its
    one Refund button not yet closed. Decided, expired and closed cards are finished by advance() itself."""
    if state.get("kind") != "sla_40h" or state.get("notification") != "sent" or type(state.get("message_id")) is not int:
        return False
    if state.get("stray_closed") or state.get("late_closed"):
        return False
    decision = state.get("decision")
    return decision is None or (decision in LATE_KEEP and not state.get("late_refund"))


def stray_closeout_pending(state: dict) -> bool:
    """A closed SLA card whose close-out steps failed and whose order the SLA sweep no longer polls."""
    return bool(state.get("kind") == "sla_40h" and state.get("late_closed") and not state.get("late_refund")
                and _closeout_pending(state))


def _unapplied_refund_tap(state: dict, now: float) -> dict | None:
    """An exact Refund tap on this card that the SLA sweep never read (it was made after the last poll, or while the
    order was already leaving the open set). Read on a copy: it is reported, never recorded as a decision."""
    probe = dict(state)
    if probe.get("decision") is None:
        apply_callbacks(probe, ra.callback_rows((probe["refund_key"],), probe["chat_id"]), now)
        if probe.get("decision") == "refund":
            return {"update_id": probe.get("update_id"), "received": probe.get("decided_at")}
        return None
    # With or without the late keyboard: if its edit failed, the original Refund button (same key) is still shown.
    apply_late_refund(probe, ra.callback_rows((probe["refund_key"],), probe["chat_id"]), now)
    if probe.get("late_refund"):
        return {"update_id": probe.get("late_update_id"), "received": probe.get("late_decided_at")}
    return None


def close_stray(root: Path, rid: str, reason: str, now: float) -> str | None:
    """Close an SLA card whose order left the SLA decision set for good (delivered, decided on the 48 h card, refunded,
    refused) while the card still shows buttons. The SLA sweep no longer polls it, so a tap on it would be lost.

    Never records or applies a decision. A Refund tap the sweep never read is kept on the state for the audit and
    returned as "refund_tap_unapplied" so the caller can hand it to an agent. Retries a failed close-out (bounded by
    CLOSEOUT_TRIES). Returns None (nothing to do), "closed", "retried" or "refund_tap_unapplied".
    Caller holds the cycle lock and has checked that the order left the set for good."""
    if reason not in STRAY_REASONS:
        raise ValueError("unknown stray close-out reason")
    if not live_runtime():
        return None  # fixtures never contact Telegram
    path = root / f"{uuid.UUID(rid)}.json"
    if not path.exists():
        return None
    with path.with_suffix(".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(path.read_text())
        if not stray_card_live(state):
            if stray_closeout_pending(state):
                key = state.get("stray_closed") or ("superseded" if state.get("superseded") else state.get("decision"))
                if key in SETTLED:
                    _finish(state, path, key)
                    return "retried"
            return None
        tap = _unapplied_refund_tap(state, now)
        key = "refund_tap_unapplied" if tap else reason
        state.update(stray_closed=key, stray_reason=reason, stray_closed_at=int(now), late_closed=True)
        if tap:
            state["stray_refund_tap"] = tap  # pending_handoffs() keeps asking the caller to post it until marked
        ra.atomic(path, state)
        _finish(state, path, key)
        return "refund_tap_unapplied" if tap else "closed"


REFUSED_WHY = ("hold", "delivered", "changed")


def note_refund_refused(root: Path, rid: str, why: str, now: float) -> None:
    """The caller could not write a recorded SLA-card Refund tap to the row (delivery, a hold or a refusal got there
    first). Kept on the card so the owner handoff survives a failed board post. Never changes the decision."""
    if why not in REFUSED_WHY:
        raise ValueError("unknown refusal class")
    path = root / f"{uuid.UUID(rid)}.json"
    with path.with_suffix(".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(path.read_text())
        if not state.get("refund_refused"):
            state["refund_refused"] = {"why": why, "at": int(now)}
            ra.atomic(path, state)


REFUSED_OUTCOMES = ("applied", "delivered", "decided_elsewhere", "order_changed")


def hold_refusal_open(state: dict) -> bool:
    """A Refund tap refused during a customer hold whose final outcome is not known yet (applied after the hold, or the
    order left the SLA decision set first and the tap was never applied)."""
    refused = state.get("refund_refused")
    return isinstance(refused, dict) and refused.get("why") == "hold" and "outcome" not in refused


def note_refused_outcome(root: Path, rid: str, outcome: str) -> None:
    """Record how a hold-refused SLA-card Refund tap ended; anything but "applied" raises a second owner handoff."""
    if outcome not in REFUSED_OUTCOMES:
        raise ValueError("unknown refused-tap outcome")
    path = root / f"{uuid.UUID(rid)}.json"
    with path.with_suffix(".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(path.read_text())
        if hold_refusal_open(state):
            state["refund_refused"]["outcome"] = outcome
            ra.atomic(path, state)


def pending_handoffs(state: dict) -> list[str]:
    """Owner handoffs recorded on this card and not yet accepted by the board: refund_tap_unapplied, refund_refused,
    refund_refused_final (a hold-refused tap that was never applied)."""
    posted = state.get("handoffs_posted") or {}
    refused = state.get("refund_refused") if isinstance(state.get("refund_refused"), dict) else {}
    kinds = []
    if state.get("stray_refund_tap") and not posted.get("refund_tap_unapplied"):
        kinds.append("refund_tap_unapplied")
    if refused and not posted.get("refund_refused"):
        kinds.append("refund_refused")
    if refused.get("outcome") not in (None, "applied") and not posted.get("refund_refused_final"):
        kinds.append("refund_refused_final")
    return kinds


def mark_handoff_posted(root: Path, rid: str, kind: str, now: float) -> None:
    path = root / f"{uuid.UUID(rid)}.json"
    with path.with_suffix(".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(path.read_text())
        state.setdefault("handoffs_posted", {})[kind] = int(now)
        ra.atomic(path, state)


def apply_late_refund(state: dict, rows, now: float) -> None:
    """A later tap on the one remaining Refund button: newer than the first decision, same chat/sender, in window."""
    if state.get("late_refund"):
        return
    floor = float(state.get("decided_at") or state["created_at"])
    for update, chat, message, sender, received, data in rows:
        try:
            received = float(received)
        except (TypeError, ValueError):
            continue
        if (data != state["refund_key"] or chat != state["chat_id"] or sender != state["chat_id"]
                or type(update) is not int or update <= int(state.get("update_id") or 0)
                or not floor <= received <= min(now, state["expires_at"])):
            continue
        state.update(late_refund=True, late_update_id=update, late_decided_at=received, late_tap_message_id=message)
        return


def _late_followup(state: dict, path: Path, now: float) -> str:
    """After delay note / no action: one live "Refund in full" button on this card until its existing expires_at."""
    first = state["decision"]
    if state.get("late_refund"):
        _finish(state, path, "refund")
        return "refund"
    if state.get("late_closed"):
        if _closeout_pending(state):
            _finish(state, path, first)  # a failed button removal / ask resolve / settle is retried, bounded
        return first
    if not state.get("late_attached") and now <= state["expires_at"]:
        try:  # a failed edit is retried next cycle and never blocks the decision the caller applies
            _attach(state, _late_keyboard(state))
        except ValueError:
            return first
        ra.register_keyboard(state["message_id"], _late_keyboard(state), carryable=True)
        state["late_attached"] = True
        ra.atomic(path, state)
    apply_late_refund(state, ra.callback_rows((state["refund_key"],), state["chat_id"]), now)
    if state.get("late_refund"):
        ra.atomic(path, state)
        _finish(state, path, "refund")
        return "refund"
    if now > state["expires_at"]:
        state["late_closed"] = True
        ra.atomic(path, state)
        _finish(state, path, first)
    return first


def advance(row: dict, root: Path, effects, now: float, deadline: str) -> str:
    """Return pending/delay_note/refund/no_action/unknown/exhausted. Caller holds the cycle lock.

    The three outcomes all carry an exact Florian button; the caller applies them to the row.
    """
    rid = str(uuid.UUID(str(row["id"])))
    if row.get("stripe_mode") != "live" or row.get("synthetic_test") is not False:
        raise ValueError("the SLA decision card is for real live orders only")
    if owner_managed(row):
        return "owner_managed"  # before reading stale decisions or creating callback state
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = root / f"{rid}.json"
    with path.with_suffix(".lock").open("a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if path.exists():
            saved = json.loads(path.read_text())
            if saved.get("stray_closed"):
                return "closed"  # closed by close_stray: it told Florian nothing was decided here, so it stays so
            recorded = saved.get("decision")
            if recorded in LATE_KEEP and saved.get("late_refund"):
                if not effects.dry_run and live_runtime():
                    _late_followup(saved, path, now)  # closes the card
                return "refund"  # the exact later tap is recorded: apply it (reference() names that tap)
            if recorded in ("delay_note", "refund", "no_action") and (
                    recorded not in LATE_KEEP or effects.dry_run or not live_runtime()):
                return recorded  # an exact button already recorded; apply it (also in dry runs)
        if effects.dry_run or not live_runtime():
            return "pending"  # fixtures never contact Telegram and never decide
        state = json.loads(path.read_text()) if path.exists() else {
            "request_id": rid, "kind": "sla_40h", "history": [], **_new_card(0)}
        if state.get("decision") == "refund":
            return "refund"
        if state.get("decision") in LATE_KEEP:
            return _late_followup(state, path, now)
        if state.get("decision") == "expired":
            if state.get("card", 1) >= MAX_CARDS:
                return "exhausted"
            ra.settle_card(state, path, SETTLED["expired"], SOURCE)  # the old card, before a re-ask replaces it
            if not ra.close_expired(state, path, _resolve_ask):
                return "pending"
            history = state.pop("history", [])
            history.append({k: state.get(k) for k in ("card", "message_id", "created_at", "expires_at", "decision")})
            state = {"request_id": rid, "kind": state["kind"], "history": history, **_new_card(state.get("card", 1))}
        if state["notification"] == "pending":
            # Freeze exactly what the card offers, so a later ETA edit cannot change this mail.
            from autopickup import plan_delay_eta
            delay_eta, source = plan_delay_eta(row, datetime.fromtimestamp(now, timezone.utc))
            state.update(delay_eta=delay_eta.isoformat(timespec="seconds") if delay_eta is not None else STATUS_ONLY_RECORDED_ETA,
                         delay_eta_source=source)
        ra.atomic(path, state)
        if state["notification"] == "pending":
            _send_card(state, path, caption(row, deadline, delay_eta, eta_planned=True), now)
        if not state.get("message_id"):
            return "pending" if state["notification"] == "pending" else "unknown"
        if not state.get("buttons_attached"):
            statuses = {state[key]: {"text": "Choice recorded; the worker will verify it.",
                                     "expires_at": state["expires_at"],
                                     "expired_text": "Expired; nothing was decided."}
                        for key in ("delay_key", "refund_key", "noaction_key")}
            ra.atomic(ra.CALLBACK_STATUS / f"fastlane-sla40-{rid}.json", statuses)
            _attach(state)
            ra.register_keyboard(state["message_id"], _keyboard(state), carryable=True)
            state["buttons_attached"] = True
            ra.atomic(path, state)
        apply_callbacks(state, ra.callback_rows((state["delay_key"], state["refund_key"], state["noaction_key"]), state["chat_id"]), now)
        ra.atomic(path, state)
        decision = state.get("decision")
        if decision is None:
            return "pending"
        if decision in LATE_KEEP:
            return _late_followup(state, path, now)
        try:
            _attach(state)  # remove the buttons once decided or expired
        except ValueError:
            pass
        if decision in ("delay_note", "refund", "no_action") and not state.get("reply_action_resolved"):
            state["reply_action_resolved"] = ra.close_durable_reply_action(state)
            ra.atomic(path, state)
        if not state.get("resolved"):
            state["resolved"] = _resolve_ask(state, path, decision)
            ra.atomic(path, state)
        ra.settle_card(state, path, SETTLED[decision], SOURCE)
        if decision == "expired":
            return "exhausted" if state.get("card", 1) >= MAX_CARDS else "pending"
        return decision


def reference(root: Path, rid: str) -> str:
    """The audit reference written next to a decision: telegram:<message_id>:<update_id>."""
    state = json.loads((root / f"{uuid.UUID(rid)}.json").read_text())
    if state.get("late_refund") and state.get("decision") in LATE_KEEP and type(state.get("late_update_id")) is int \
            and type(state.get("message_id")) is int:
        return f"telegram:{state['message_id']}:{state['late_update_id']}"  # the Refund tap after the first decision
    if state.get("decision") not in ("delay_note", "refund", "no_action") \
            or type(state.get("update_id")) is not int or type(state.get("message_id")) is not int:
        raise ValueError("no exact button decision recorded")
    return f"telegram:{state['message_id']}:{state['update_id']}"
