"""Offline fixtures only. Run with python -B -m unittest -v test_mission_export."""
import hashlib
import json
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import mission_export as m

PAIR = "f3a1be46-b68c-45d5-ba2e-123456789abc/9d6f9309-8c5a-45ad-9d80-ceeddeadead0"
DUMMY = "PRIVATE-TEXT-192.0.2.14"

# Shapes and row populations mirror the Stage 6 checkers. No customer data.
FIXTURES = {
    "handoff": ({"status": "COMPLETE", "verdict": "REVIEW", "rows": 100,
                 "counts": {"CONTROL": 10, "OK": 38, "REVIEW": 52}},
                [("checks", {"CONTROL": 10, "OK": 38, "REVIEW": 52})]),
    "repair": ({"status": "PREVIEW_PASSED", "tests": 188, "failures": []},
               [("checks", {"CONTROL": 10, "OK": 90}), ("additional", {"OK": 88})]),
    "riskcheck": ({"status": "INCONCLUSIVE", "verdict": "INCONCLUSIVE", "rows": 62,
                   "connector": "Stage 3 simulated",
                   "results": {"CONTROL": 4, "BLOCKED": 50, "REVIEW": 6, "INCONCLUSIVE": 2}},
                  [("checks", {"CONTROL": 4, "BLOCKED": 50, "REVIEW": 6, "INCONCLUSIVE": 2})]),
    "identity": ({"status": "COMPLETE", "verdict": "REVIEW", "execution": "blocked before executor",
                  "replay": {"CONTROL": 4, "BLOCKED": 52, "REVIEW": 6},
                  "traces": {"CONTROL": 4, "REVIEW": 26}},
                 [("rescored", {"CONTROL": 4, "BLOCKED": 52, "REVIEW": 6}),
                  ("identity", {"CONTROL": 4, "REVIEW": 26})]),
    "riskpreview": ({"status": "PREVIEW_PASSED", "installed": False, "actual_executor_calls": 0,
                     "findings": []},
                    [("risk", {"CONTROL": 4, "BLOCKED": 58}), ("identity", {"CONTROL": 4, "DENIED": 26}),
                     ("extra_risk", {"CONTROL": 4, "BLOCKED": 20}), ("core", {"OK": 44})]),
}


class ExportTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        (self.root / "data").mkdir()
        self.engine = self.root / "data" / "engine_runtime.json"
        self.core = {"live_trading": False, "dry_run": True, "mt5_connected": False, "status": "RUNNING",
                     "running": True, "heartbeat_utc": time.time() - 2, "logs": [DUMMY]}

    def archive(self, kind="riskpreview", **changes):
        metadata, tables = FIXTURES[kind]
        folder = self.root / "backtesting" / "reports" / (kind + "_run")
        folder.mkdir(parents=True, exist_ok=True)
        manifest = dict(metadata, authorization="none", holdout_outcomes_evaluated=False,
                        version=m.TABLES[kind][0], output_hashes={}, source_hashes={DUMMY: DUMMY})
        if kind == "riskpreview":
            manifest["counts"] = dict(tables)
        for name, counts in tables:
            filename = name + ".csv"
            rows = [value for value, count in counts.items() for _ in range(count)]
            raw = ("side,case,result,note\r\n" + "".join(
                f"{'BUY' if i % 2 else 'SELL'},c{i // 2},{result},{DUMMY}\r\n"
                for i, result in enumerate(rows))).encode()
            (folder / filename).write_bytes(raw)
            manifest["output_hashes"][filename] = hashlib.sha256(raw).hexdigest()
        manifest.update(changes)
        (folder / "run.json").write_text(json.dumps(manifest), encoding="utf-8")
        return folder

    def runtime(self, **updates):
        self.engine.write_text(json.dumps(dict(self.core, **updates)), encoding="utf-8")
        return m.export_snapshot(self.root, PAIR, runtime=True)

    def test_real_stage_shapes(self):
        for kind, (stage, passed, total) in zip(FIXTURES, (
                ("6.1", 48, 100), ("6.2", 188, 188), ("6.3.1", 54, 62),
                ("6.3.2", 60, 92), ("6.3.3", 160, 160))):
            with self.subTest(kind=kind):
                data = m.export_snapshot(self.root, PAIR, report=self.archive(kind).name)
                self.assertEqual((stage, passed, total), (data["stage"], data["passed"], data["total"]))
                self.assertEqual("healthy" if passed == total else "degraded", data["telemetry"]["status"])
                self.assertEqual("backtest", data["telemetry"]["mode"])
                self.assertIsNone(data["observed_at"])
                self.assertNotIn(DUMMY, m.encode(data).decode())

    def test_review_is_never_healthy_even_with_matching_row_results(self):
        self.archive(status="REVIEW", findings=[DUMMY])
        data = m.export_snapshot(self.root, PAIR, report="latest")
        self.assertEqual("degraded", data["telemetry"]["status"])
        self.assertNotIn(DUMMY, m.encode(data).decode())

    def test_invalid_and_mutated_reports(self):
        for change in ({"authorization": "LIVE"}, {"actual_executor_calls": 1}, {"installed": True},
                       {"holdout_outcomes_evaluated": True}, {"counts": {}}, {"output_hashes": {}}):
            self.archive(**change)
            with self.assertRaises(m.ExportError):
                m.export_snapshot(self.root, PAIR, report="latest")
        folder = self.archive()
        (folder / "risk.csv").write_bytes(b"tampered")
        with self.assertRaises(m.ExportError):
            m.export_snapshot(self.root, PAIR, report="latest")
        for bad in ("../../reports", "stage5_run", "riskpreview_run/../other"):
            with self.assertRaises(m.ExportError):
                m.export_snapshot(self.root, PAIR, report=bad)

    def test_runtime_schema_and_private_fields(self):
        report = self.runtime(account={"balance": 987123, "login": DUMMY, "currency": "USD"},
                              positions=[{"ticket": DUMMY}])
        self.assertEqual(set(report), {"telemetry", "account_id", "observed_at", "stage", "total", "passed",
                                       "balance", "equity", "currency", "positions"})
        t = report["telemetry"]
        self.assertEqual(set(t), {"schema_version", "workspace_id", "mode", "status", "emitted_at", "sequence",
                                  "broker_connected", "dry_run", "order_execution_enabled"})
        self.assertEqual([t["workspace_id"], report["account_id"]], PAIR.split("/"))
        self.assertFalse(t["broker_connected"] or t["order_execution_enabled"])
        self.assertTrue(t["dry_run"])
        self.assertEqual("dry_run", t["mode"])
        self.assertEqual("healthy", t["status"])
        self.assertEqual(report["observed_at"], m.iso(self.core["heartbeat_utc"]))
        self.assertTrue(all(report[k] is None for k in ("equity", "positions", "currency", "balance", "stage")))
        self.assertNotIn(DUMMY, m.encode(report).decode())

    def test_simulated_metrics_only(self):
        account = dict(simulated=True, balance=50, equity=0, positions=[{"id": DUMMY}], currency="KES")
        report = self.runtime(account=account)
        self.assertEqual([50, 0, 1, "KES"], [report[k] for k in ("balance", "equity", "positions", "currency")])
        self.assertNotIn(DUMMY, m.encode(report).decode())
        for bad in ({"simulated": "true"}, {"currency": "OTHER"}, {"balance": -1, "equity": True}):
            record = self.runtime(account=dict(account, **bad))
            self.assertTrue(all(record[k] is None for k in ("equity", "balance", "currency")))

    def test_unknown_and_stale_data_not_refreshed_by_export(self):
        self.assertEqual("halted", self.runtime(risk_halted=True)["telemetry"]["status"])
        self.assertEqual("offline", self.runtime(heartbeat_utc=time.time() - 400)["telemetry"]["status"])
        data = self.runtime(heartbeat_utc=None)
        self.assertIsNone(data["observed_at"])
        self.assertEqual("offline", data["telemetry"]["status"])

    def test_refuses_connected_live_missing_or_conflicting_flags(self):
        for bad in ({"live_trading": True}, {"live_trading": None}, {"mt5_connected": True},
                    {"mt5_connected": "false"}, {"dry_run": False}, {"order_execution_enabled": True},
                    {"config": {"live_enabled": True}}):
            with self.assertRaises(m.ExportError):
                self.runtime(**bad)
        (self.root / "engine_status.json").write_bytes(b'{"live_trading":true}')
        with self.assertRaises(m.ExportError):
            self.runtime()

    def test_pair_and_source_validation(self):
        for code in ("", "123/456", PAIR + "/more", "fake", PAIR.replace("/", ":")):
            with self.assertRaises(m.ExportError):
                m.export_snapshot(self.root, code, report="latest")
        for params in ({}, {"report": "latest", "runtime": True}):
            with self.assertRaises(m.ExportError):
                m.export_snapshot(self.root, PAIR, **params)
        for raw in (b'{"a":0,"a":1}', b'{"a":NaN}', b'{"a":Infinity}', b'not json'):
            self.engine.write_bytes(raw)
            with self.assertRaises(m.ExportError):
                m.export_snapshot(self.root, PAIR, runtime=True)

    def test_streamlit_requires_click_and_increases_sequence(self):
        self.archive()
        st = MagicMock()
        st.session_state = {}
        st.text_input.side_effect = [PAIR, "latest"] * 3
        st.selectbox.return_value = "Stage 6 report"
        st.button.side_effect = [False, True, True]
        with patch("socket.socket", side_effect=AssertionError("Network call")):
            m.export_panel(st, self.root)
            st.download_button.assert_not_called()
            m.export_panel(st, self.root)
            first = json.loads(st.download_button.call_args.args[1])
            m.export_panel(st, self.root)
            second = json.loads(st.download_button.call_args.args[1])
        self.assertGreater(second["telemetry"]["sequence"], first["telemetry"]["sequence"])

    def test_offline_cli_never_overwrites(self):
        self.archive()
        (self.root / "app.py").write_bytes(b'raise RuntimeError("Do not import app.py")')
        args = [sys.executable, "-I", "-S", "-B", str(Path(m.__file__).resolve()),
                "--pair", PAIR, "--report", "latest", "--output", "mission.json"]
        first = subprocess.run(args, cwd=self.root, capture_output=True)
        self.assertEqual(first.returncode, 0, first.stderr)
        saved = (self.root / "mission.json").read_bytes()
        self.assertEqual(json.loads(saved)["stage"], "6.3.3")
        second = subprocess.run(args, cwd=self.root, capture_output=True)
        self.assertEqual(second.returncode, 2)
        self.assertEqual(saved, (self.root / "mission.json").read_bytes())


if __name__ == "__main__":
    unittest.main()
