#!/usr/bin/env python3
"""Resolve a pickup-exported paid offer against Release's offer bindings."""

import argparse
from datetime import datetime, timedelta
import json
from pathlib import Path
import re

SHA256 = re.compile(r"[0-9a-f]{64}")


def text_release_plan(request, bindings, payment_deadline):
    ranked_offer = request.get("ranked_checkout_offer")
    scores_only_offer = request.get("scores_only_checkout_offer")
    if ranked_offer is None and scores_only_offer is None:
        return None
    if ranked_offer is not None and scores_only_offer is not None:
        raise ValueError("conflicting checkout commitments")
    scores_only = scores_only_offer is not None
    offer = scores_only_offer if scores_only else ranked_offer
    if not isinstance(offer, dict):
        raise ValueError("invalid text checkout offer")
    # CR-931: API-served orders reach here only with a scores-only offer the pickup exported under apiEndpoints true.
    access = request.get("access_type")
    if (request.get("benchmarks"), request.get("visibility")) != (["jevbench"], "public") or not (
        access == "open_weights" or (access == "api_endpoint" and scores_only)
    ):
        raise ValueError("checkout offer is outside the public text route")

    offer_id = offer.get("id")
    if not isinstance(offer_id, str) or not SHA256.fullmatch(offer_id):
        raise ValueError("invalid text checkout offer ID")
    binding = bindings.get(offer_id)
    if binding is None:
        raise ValueError("no Release binding for this text checkout offer")
    plan = {"offerId": offer_id}
    expires_at = binding["expiresAt"]
    expected_offer = {"id": offer_id, "expiresAt": expires_at}
    if scores_only:
        if binding.get("mode") != "scores_only" or "comparisonDate" in binding:
            raise ValueError("invalid scores-only Release binding")
        if type(offer.get("expiresAt")) is not int or type(expires_at) is not int or expires_at <= 0:
            raise ValueError("invalid scores-only expiry")
        expected_offer["mode"] = "scores_only"
        plan["mode"] = "scores_only"
        for field in ("drawFreezeSha256", "scoringEligibilityReceiptSha256"):
            digest = binding.get(field)
            if not isinstance(digest, str) or not SHA256.fullmatch(digest):
                raise ValueError(f"scores-only Release binding requires {field}")
            plan[field] = digest
    else:
        if binding.get("mode", "ranked") != "ranked":
            raise ValueError("invalid ranked Release binding")
        expected_offer["comparisonDate"] = binding["comparisonDate"]
        plan["comparisonDate"] = binding["comparisonDate"]
    if offer != expected_offer:
        raise ValueError("checkout commitment differs from the Release binding")

    draw = binding["drawRelease"]
    profile = binding["scoringProfileSha256"]
    if not isinstance(draw, str) or not draw or not isinstance(profile, str) or not SHA256.fullmatch(profile):
        raise ValueError("Release binding requires the exact draw and scoring profile")
    if type(binding["synthetic"]) is not bool:
        raise ValueError("Release binding must declare whether it is synthetic")
    deadline_text = payment_deadline.removesuffix("Z") + "+00:00" if payment_deadline.endswith("Z") else payment_deadline
    deadline = datetime.fromisoformat(deadline_text)
    if deadline.utcoffset() != timedelta(0):
        raise ValueError("pickup payment deadline must be an explicit UTC timestamp")

    return {
        **plan,
        "requestId": request["id"],
        "paymentDeadline": payment_deadline,
        "drawRelease": draw,
        "scoringProfileSha256": profile,
        "synthetic": binding["synthetic"],
    }


def ranked_release_plan(request, bindings, payment_deadline):
    if request.get("scores_only_checkout_offer") is not None:
        raise ValueError("scores-only commitment requires the text Release caller")
    return text_release_plan(request, bindings, payment_deadline)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--request", type=Path, required=True, help="redacted pickup request.json")
    parser.add_argument("--bindings", type=Path, required=True, help="Release-owned offer bindings keyed by ID")
    parser.add_argument("--payment-deadline", required=True, help="canonical payment deadline from pickup")
    args = parser.parse_args()
    try:
        request = json.loads(args.request.read_text())
        bindings = json.loads(args.bindings.read_text())
        plan = text_release_plan(request, bindings, args.payment_deadline)
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as exc:
        parser.exit(1, f"Release planning refused ({type(exc).__name__})\n")
    print(json.dumps(plan, sort_keys=True))


if __name__ == "__main__":
    main()
