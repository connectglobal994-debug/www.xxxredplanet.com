"""Offline Red Planet Mission Control export. Python 3.10+, standard library only."""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import re
import stat
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

# Only the scored tables from each report contribute to the totals. Source
# backups, patches, free-form text, diagnostics and repeated preflight runs do not.
TABLES = {
    "handoff": ("6.1", {"checks": 100}),
    "repair": ("6.2", {"checks": 100, "additional": 88}),
    "riskcheck": ("6.3.1", {"checks": 62}),
    "identity": ("6.3.2", {"rescored": 62, "identity": 30}),
    "riskpreview": ("6.3.3", {"risk": 62, "identity": 30, "extra_risk": 24, "core": 44}),
}
UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
RUNTIME = ("data/engine_runtime.json", "engine_status.json", "runtime_status.json", "telemetry.json")
BEATS = ("heartbeat_utc", "last_heartbeat_utc", "heartbeat")
HALTS = ("guardian_halt", "guardian_halted", "risk_halted", "execution_halted", "halted")
DISABLED = ("live_trading", "live_enabled", "broker_connected", "mt5_connected",
            "order_execution_enabled", "execution_enabled")
MAX_BYTES = 4 << 20
UTC = timezone.utc


class ExportError(ValueError):
    """Only messages constructed here may be displayed by the UI."""


def require(ok, message="Incomplete or inconsistent local data. Check the selected source."):
    if not ok:
        raise ExportError(message)


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "Duplicate JSON field.")
    return obj


def invalid_number(_):
    raise ExportError("Invalid numeric value.")


def local(path):
    path = Path(path)
    require(not str(path).startswith(("\\\\", "//")) and ".." not in path.parts,
            "Choose a local folder without parent traversal.")
    return path.absolute()


def checked(path, directory=False):
    info = path.lstat()
    require(not getattr(info, "st_file_attributes", 0) & 0x400 and
            (stat.S_ISDIR if directory else stat.S_ISREG)(info.st_mode),
            "Links, junctions and special files cannot be used.")
    return info


def read(path):
    before = checked(path)
    require(0 < before.st_size <= MAX_BYTES, "Source file empty or over 4 MiB.")
    with path.open("rb") as src:
        raw = src.read(before.st_size + 1)
    after = checked(path)
    require(before.st_size == len(raw) == after.st_size and
            (before.st_ino, before.st_mtime_ns) == (after.st_ino, after.st_mtime_ns),
            "Source changed during reading. Try again.")
    return raw


def parse(raw):
    record = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique, parse_constant=invalid_number)
    require(isinstance(record, dict))
    return record


def pairing(code):
    code = code.strip().lower()
    require(re.fullmatch(UUID + "/" + UUID, code), "Use the two website IDs separated by /.")
    return code.split("/")


def report_type(name):
    prefix, _, suffix = name.partition("_")
    return prefix if prefix in TABLES and re.fullmatch(r"[A-Za-z0-9_-]{1,80}", suffix) else None


def report_folder(root, name):
    base = root / "backtesting" / "reports"
    checked(base.parent, True)
    checked(base, True)
    if name == "latest":
        newest = None
        for index, folder in enumerate(base.iterdir()):
            require(index < 10000, "Too many directories. Specify a Stage 6 report explicitly.")
            if report_type(folder.name):
                checked(folder, True)
                # File time selects an archive only. It never becomes observed_at.
                item = (checked(folder / "run.json").st_mtime_ns, folder.name)
                if not newest or item > newest:
                    newest = item
        require(newest, "No Stage 6 archive found under backtesting/reports.")
        name = newest[1]
    require(report_type(name), "Use latest or the Stage 6 folder name without a path.")
    folder = base / name
    checked(folder, True)
    return folder


def scored_rows(folder, hashes, table, expected, allowed):
    filename = table + ".csv"
    raw = read(folder / filename)
    require(hashlib.sha256(raw).hexdigest() == hashes.get(filename),
            "A scored table does not match the report manifest.")
    rows = csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
    fields = rows.fieldnames or []
    require({"side", "case", "result"} <= set(fields) and len(fields) == len(set(fields)))
    results, seen = Counter(), set()
    for row in rows:
        key = tuple(row.get(k) for k in ("side", "case", "path", "mode", "phase"))
        require(len(seen) < expected and key not in seen and row["side"] in ("BUY", "SELL")
                and row["case"] and row["result"] in allowed and None not in row
                and None not in row.values())
        seen.add(key)
        results[row["result"]] += 1
    require(len(seen) == expected, "Incomplete set of Stage 6 checks.")
    return results


def stage_summary(root, name):
    folder = report_folder(root, name)
    version, tables = TABLES[report_type(folder.name)]
    raw = read(folder / "run.json")
    m = parse(raw)
    require(m.get("version") == version and m.get("authorization") == "none"
            and m.get("holdout_outcomes_evaluated") is False, "Expected an offline Stage 6 report.")
    for k in ("orders", "broker_calls", "actual_executor_calls"):
        require(type(m.get(k, 0)) is int and m.get(k, 0) == 0)
    require(all(m.get(k, False) is False for k in (*DISABLED, "installed")))
    require(isinstance(m.get("output_hashes"), dict))
    totals = {}
    for table, count in tables.items():
        if table == "identity":
            success = {"CONTROL", "DENIED"}
        elif table in ("risk", "extra_risk", "rescored") or version == "6.3.1":
            success = {"CONTROL", "BLOCKED"}
        elif table in ("core", "additional"):
            success = {"OK"}
        else:
            success = {"CONTROL", "OK"}
        totals[table] = scored_rows(folder, m["output_hashes"], table, count,
                                    success | {"REVIEW", "INCONCLUSIVE", "NOT RUN"})
    require(read(folder / "run.json") == raw, "Report changed during reading. Try again.")
    if version == "6.1":
        require(m.get("status") == "COMPLETE" and m.get("rows") == 100)
        recorded = {"checks": m.get("counts")}
    elif version == "6.2":
        require(m.get("tests") == 188 and isinstance(m.get("failures"), list))
        recorded = {}
    elif version == "6.3.1":
        require(m.get("rows") == 62 and m.get("connector") == "Stage 3 simulated")
        recorded = {"checks": m.get("results")}
    elif version == "6.3.2":
        require(m.get("execution") == "blocked before executor")
        recorded = {"rescored": m.get("replay"), "identity": m.get("traces")}
    else:
        require(m.get("installed") is False and m.get("actual_executor_calls") == 0
                and isinstance(m.get("findings"), list))
        recorded = m.get("counts")
        require(isinstance(recorded, dict) and set(recorded) == set(tables))
    for table, counts in recorded.items():
        require(isinstance(counts, dict) and all(type(n) is int for n in counts.values())
                and counts == dict(totals[table]), "Report totals do not match the scored tables.")
    if version in ("6.2", "6.3.3"):
        require(m.get("status") in ("PREVIEW_PASSED", "REVIEW"))
        clean = m["status"] == "PREVIEW_PASSED"
    else:
        require(m.get("status") in ("COMPLETE", "INCONCLUSIVE")
                and m.get("verdict") in ("CHECKS PASSED", "REVIEW", "INCONCLUSIVE"))
        clean = m["status"] == "COMPLETE" and m["verdict"] == "CHECKS PASSED"
    total = sum(tables.values())
    passed = sum(rows[result] for rows in totals.values()
                 for result in ("CONTROL", "OK", "DENIED", "BLOCKED"))
    clean = clean and not (m.get("failures") or m.get("findings") or m.get("notes"))
    status = "healthy" if clean and passed == total else "degraded"
    return status, {"stage": version, "passed": passed, "total": total}


def heartbeat(record):
    for k in BEATS:
        value = record.get(k)
        if value is None:
            continue
        if isinstance(value, str) and not value.isdecimal():
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
            require(dt.tzinfo)
            stamp = dt.timestamp()
        else:
            require(type(value) in (str, int, float))
            stamp = float(value)
            if stamp >= 1e12:
                stamp /= 1000
        require(946684800 <= stamp < 4102444800, "Invalid engine heartbeat.")
        return stamp
    return None


def iso(timestamp):
    return datetime.fromtimestamp(timestamp, UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def runtime_summary(root, now):
    # Never infer offline mode from CLI flags, file timestamps or a website ID.
    candidates = []
    halted = False
    for rel in (*RUNTIME, "data/trade_state.json", "data/risk_state.json"):
        path = root / rel
        try:
            checked(path.parent, True)
            record = parse(read(path))
        except FileNotFoundError:
            continue
        nodes = [record] + [record[k] for k in ("system_health", "safety", "config", "core", "runtime",
                                                 "account", "account_snapshot", "account_info")
                            if isinstance(record.get(k), dict)]
        for node in nodes:
            require(all(node.get(k, False) is False for k in DISABLED)
                    and node.get("dry_run", True) is True
                    and str(node.get("mode", "")).lower() != "live",
                    "Runtime evidence conflicts with offline dry-run mode. Choose a Stage 6 report.")
            halted |= any(node.get(k) is True for k in HALTS)
        if rel in RUNTIME and record:
            candidates.append((heartbeat(record), record))
    require(candidates, "No Mission Control runtime file found.")
    beat, core = max(candidates, key=lambda item: item[0] or 0)
    require(core.get("dry_run") is True and core.get("live_trading") is False
            and core.get("mt5_connected") is False,
            "The engine must explicitly report dry run, live trading off and MT5 disconnected.")
    require(beat is None or beat <= now, "Engine clock is ahead. Check the PC time.")
    state = str(core.get("status", "")).upper()
    if halted or state in ("HALTED", "BLOCKED"):
        status = "halted"
    elif beat is None or now - beat > 300 or core.get("running") is False or state == "OFFLINE":
        status = "offline"
    elif now - beat <= 30 and state in ("OK", "RUNNING", "ACTIVE", "HEALTHY") and core.get("running") is True:
        status = "healthy"
    else:
        status = "degraded"
    result = {"observed_at": iso(beat) if beat is not None else None}
    # Only explicitly simulated numbers from this exact snapshot are eligible.
    # Never merge a native account snapshot or a separate positions file.
    account = next((core[k] for k in ("account", "account_snapshot", "account_info")
                    if isinstance(core.get(k), dict)), {})
    if account.get("simulated") is True and account.get("available", True) is True:
        currency = account.get("currency")
        if currency in ("USD", "EUR", "GBP", "KES"):
            for key, minimum in (("balance", 0), ("equity", -1e12)):
                value = account.get(key)
                if type(value) in (int, float) and minimum <= value <= 1e12 and math.isfinite(value):
                    result[key] = value
                    result["currency"] = currency
        positions = account.get("positions", account.get("open_positions"))
        if isinstance(positions, list) and len(positions) <= 1_000_000:
            result["positions"] = len(positions)
    return status, result


def export_snapshot(root, pair, *, report=None, runtime=False, previous=-1):
    """Build one fresh snapshot from one explicit source. No writes or network access."""
    require((report is not None) != runtime, "Select a Stage 6 report or dry-run runtime.")
    workspace, account = pairing(pair)
    try:
        root = local(root)
        checked(root, True)
        if runtime:
            status, summary = runtime_summary(root, time.time())
        else:
            status, summary = stage_summary(root, report)
        sequence = max(time.time_ns() // 1_000_000, previous + 1)
        require(0 <= sequence <= 2**53 - 1)
        telemetry = dict(schema_version="rp-telemetry-v1", workspace_id=workspace,
                         mode="dry_run" if runtime else "backtest",
                         emitted_at=iso(sequence / 1000), sequence=sequence, status=status,
                         broker_connected=False, dry_run=True, order_execution_enabled=False)
        payload = dict(telemetry=telemetry, account_id=account, observed_at=None, stage=None,
                       passed=None, total=None, balance=None, equity=None, currency=None, positions=None)
        payload.update(summary)
        return payload
    except ExportError:
        raise
    except (KeyError, OSError, ValueError, TypeError, OverflowError, RecursionError, csv.Error):
        raise ExportError("Could not safely read the selected local data. Check the report or runtime files.") from None


def encode(payload):
    return (json.dumps(payload, indent=2, allow_nan=False) + "\n").encode("utf-8")


def export_panel(st, root):
    """Optional Streamlit integration. Only an explicit click prepares a download."""
    with st.expander("Export to Trading Center"):
        st.caption("Offline snapshot · No broker access or automatic upload")
        code = st.text_input("Website pairing code", key="rp_export_pair", help="Use the two website IDs only.")
        runtime = st.selectbox("Source", ("Stage 6 report", "Dry-run runtime"), key="rp_source") == "Dry-run runtime"
        report = None if runtime else st.text_input("Report folder", "latest", key="rp_archive")
        if not code:
            return
        try:
            pairing(code)
            if st.button("Prepare snapshot", key="rp_prepare"):
                packet = export_snapshot(root, code, report=report, runtime=runtime,
                                         previous=st.session_state.get("rp_last_export_ms", -1))
                st.session_state["rp_last_export_ms"] = packet["telemetry"]["sequence"]
                st.session_state["rp_download"] = ((code, report), packet)
            saved = st.session_state.get("rp_download")
            if saved and saved[0] == (code, report):
                packet = saved[1]
                if time.time() * 1000 - packet["telemetry"]["sequence"] >= 120000:
                    st.caption("Expired. Prepare another snapshot.")
                    return
                st.json(packet)
                st.download_button("Download JSON", encode(packet), "mission.json", "application/json")
                st.caption("Import in the signed-in Trading Center within two minutes of preparation.")
        except ExportError as exc:
            st.session_state.pop("rp_download", None)
            st.warning(str(exc))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd(), help="Local bot root (default current directory)")
    parser.add_argument("--pair", required=True, help="Website workspace UUID/demo account UUID")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--report", help="Stage 6 folder name under backtesting/reports, or latest")
    source.add_argument("--runtime", action="store_true", help="Only explicitly disconnected dry runs")
    parser.add_argument("--output", required=True, type=Path, help="New local .json file")
    args = parser.parse_args()
    try:
        packet = export_snapshot(args.root, args.pair, report=args.report, runtime=args.runtime)
        output = local(args.output)
        require(output.suffix.lower() == ".json", "Choose a new JSON filename.")
        checked(output.parent, True)
        with output.open("xb") as file:
            file.write(encode(packet))
    except ExportError as exc:
        parser.exit(2, str(exc) + "\n")
    except OSError:
        parser.exit(2, "Could not create a new local JSON file. Choose a writable location and unused name.\n")
    print("Snapshot created. Review the JSON and import it in Trading Center within two minutes.")


if __name__ == "__main__":
    main()
