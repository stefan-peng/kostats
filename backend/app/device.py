from __future__ import annotations

from .diagnostics import observed, record

import logging
import sqlite3
import tempfile
import threading
from concurrent.futures import Future
from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .config import (
    is_labeled_kobo_volume,
    kobo_volume_candidates,
    kobo_volume_is_configured,
    kobo_volume_is_default_mount_path,
)
from .covers import populate_cover_cache
from .devices import LEGACY_DEVICE_ID, DeviceRegistry, detect_device_identity, stable_id
from .errors import ImportError
from .persistence import index_lock
from .storage import SnapshotStore, combined_content_hash, copy_sqlite_database, hash_file
from .sidecars import build_sidecar_snapshot, serialize_sidecar_snapshot, sidecar_snapshot_hash


KOBO_DB_CANDIDATES = [
    ".adds/koreader/settings/statistics.sqlite3",
    ".adds/koreader/settings/statistics.sqlite",
    ".adds/koreader/statistics.sqlite3",
    "koreader/settings/statistics.sqlite3",
]
DEVICE_LOCK = threading.RLock()
AUTO_IMPORT_LOCK = DEVICE_LOCK
AUTO_IMPORT_FLIGHTS_LOCK = threading.Lock()
AUTO_IMPORT_FLIGHTS: dict[tuple[Path, str], Future] = {}
KOBO_SNAPSHOT_SOURCES = {"kobo", "kobo-auto"}
logger = logging.getLogger(__name__)
STATUS_LOG_LOCK = threading.Lock()
_last_device_state: tuple | None = None


def log_device_state(status: dict[str, Any]) -> None:
    global _last_device_state
    state = (status["mounted"], status["database_found"], bool(status["permission_error"]))
    with STATUS_LOG_LOCK:
        if state != _last_device_state:
            _last_device_state = state
            logger.info("Kobo status: mounted=%s database_found=%s access_blocked=%s", *state)


@dataclass(frozen=True)
class CandidateStatus:
    path: str
    exists: bool
    readable: bool
    error: str | None = None


def inspect_candidate(path: Path) -> CandidateStatus:
    try:
        exists = path.exists()
        readable = exists and path.is_file()
        if readable:
            with path.open("rb") as handle:
                handle.read(16)
        return CandidateStatus(str(path), exists, readable)
    except PermissionError as exc:
        return CandidateStatus(str(path), True, False, str(exc))
    except OSError as exc:
        return CandidateStatus(str(path), False, False, str(exc))


def inspect_volume(root: Path) -> tuple[bool, list[CandidateStatus]]:
    mounted = root.exists()
    candidates = [inspect_candidate(root / candidate) for candidate in KOBO_DB_CANDIDATES]
    return mounted, candidates


def device_status(volume: Path | None = None) -> dict[str, Any]:
    roots = [volume] if volume is not None else kobo_volume_candidates()
    if not roots:
        roots = []

    explicit_root = volume is not None or kobo_volume_is_configured()
    inspected = [(root, *inspect_volume(root)) for root in roots]
    labeled_roots = {root for root, mounted, _ in inspected if mounted and is_labeled_kobo_volume(root)}
    selected = next(
        (
            (root, mounted, candidates, readable)
            for root, mounted, candidates in inspected
            if (readable := next((candidate for candidate in candidates if candidate.readable), None)) is not None
        ),
        None,
    )
    primary = selected or next(((root, mounted, candidates, None) for root, mounted, candidates in inspected if mounted), None)
    if primary is None:
        root = roots[0] if roots else Path("")
        mounted = False
        candidates = []
        readable = None
    else:
        root, mounted, candidates, readable = primary

    permission_error = None
    if readable is None:
        permission_error = next((candidate.error for candidate in candidates if candidate.error), None)
    trusted_mount_path = explicit_root or root in labeled_roots or kobo_volume_is_default_mount_path(root)
    selected_mounted = readable is not None or (mounted and trusted_mount_path)
    status = {
        "mount_path": str(root),
        "mounted": selected_mounted,
        "database_found": readable is not None,
        "selected_path": readable.path if readable else None,
        "permission_error": permission_error,
        "candidates": [candidate.__dict__ for candidate in candidates],
        "searched_mount_paths": [str(root) for root in roots],
    }
    if volume is None:
        log_device_state(status)
    return status


@observed("device.import_from_kobo")
def import_from_kobo(store: SnapshotStore, volume: Path | None = None, device: dict[str, Any] | None = None) -> dict[str, Any]:
    status = device_status(volume)
    if not status["mounted"]:
        raise ImportError(f"Kobo is not mounted at {status['mount_path']}")
    if not status["selected_path"]:
        if status["permission_error"]:
            raise ImportError(
                "Kobo is mounted, but the app could not read the KOReader database. "
                "Use manual upload or grant this app permission to read the Kobo volume."
            )
        raise ImportError("Kobo is mounted, but no KOReader statistics.sqlite3 file was found.")

    root = Path(status["mount_path"])
    with DEVICE_LOCK, index_lock(store.root / ".device-operation"):
        registry = DeviceRegistry(store.root)
        detected_id = str(detect_device_identity(root)["id"]) if device else None
        device = device or registry.ensure_for_volume(root)
        sidecar_snapshot = build_sidecar_snapshot(root)
        try:
            populate_cover_cache(root, sidecar_snapshot["records"], store.root)
        except Exception as exc:
            record("operation", "covers.populate", outcome="error", exception_type=type(exc).__name__)
        sidecar_payload = serialize_sidecar_snapshot(sidecar_snapshot)
        meta = store.import_file(
            Path(status["selected_path"]),
            source_kind="kobo",
            source_path=status["selected_path"],
            sidecar_payload=sidecar_payload,
            device=device,
        )
        if detected_id:
            registry.assign_volume(detected_id, device["id"])
    logger.info("Imported Kobo snapshot %s", meta.id)
    return {"snapshot": meta.__dict__, "device": status}


def latest_auto_import_snapshot(store: SnapshotStore, device_id: str) -> Any | None:
    for snapshot in store.list_snapshots():
        if snapshot.get("source") in KOBO_SNAPSHOT_SOURCES and snapshot.get("device_id") == device_id:
            return store.resolve(snapshot["id"])
    return None


def device_from_snapshot_history(
    registry: DeviceRegistry,
    detected: dict[str, str | None],
    snapshot: dict[str, Any],
) -> dict[str, Any] | None:
    device_id = snapshot.get("device_id")
    if not device_id:
        return None
    if device := registry.resolve(str(device_id)):
        return device
    if device_id == LEGACY_DEVICE_ID:
        return registry.legacy_device_for_source("kobo")
    return registry.upsert(
        device_id=str(device_id),
        label=snapshot.get("device_label") or str(detected.get("label") or "Kobo device"),
        model=snapshot.get("device_model") or detected.get("model"),
        koreader_version=detected.get("koreader_version"),
        source="kobo",
    )


def resolve_auto_import_device(
    store: SnapshotStore,
    registry: DeviceRegistry,
    volume: Path,
    source: Path,
) -> dict[str, Any] | None:
    detected = detect_device_identity(volume)
    detected_id = str(detected["id"])
    device_id = registry.assigned_id(detected_id)
    if device := registry.resolve(device_id):
        return device

    # Only continue anonymous legacy history at its original database path.
    # A hardware identity or explicit assignment must never inherit it by count.
    path_identity = stable_id("kobo", f"{detected['model'] or 'unknown'}:{volume}")
    for snapshot in store.list_snapshots():
        if snapshot.get("source") not in KOBO_SNAPSHOT_SOURCES:
            continue
        if snapshot.get("device_id") == device_id:
            return device_from_snapshot_history(registry, detected, snapshot)
        if (
            device_id == detected_id == path_identity
            and snapshot.get("device_id") == LEGACY_DEVICE_ID
            and snapshot.get("source_path") == str(source)
        ):
            return device_from_snapshot_history(registry, detected, snapshot)
    return None


@observed("device.auto_import_from_kobo")
def auto_import_from_kobo(store: SnapshotStore, volume: Path | None = None) -> dict[str, Any]:
    status = device_status(volume)
    if not status["selected_path"]:
        return _auto_import_from_kobo(store, status)
    # Concurrent tabs share the current check instead of queueing full scans.
    key = (store.root.resolve(), status["selected_path"])
    with AUTO_IMPORT_FLIGHTS_LOCK:
        future = AUTO_IMPORT_FLIGHTS.get(key)
        owner = future is None
        if owner:
            future = Future()
            AUTO_IMPORT_FLIGHTS[key] = future
    if not owner:
        return deepcopy(future.result())
    try:
        result = _auto_import_from_kobo(store, status)
        future.set_result(result)
        return deepcopy(result)
    except BaseException as exc:
        future.set_exception(exc)
        raise
    finally:
        with AUTO_IMPORT_FLIGHTS_LOCK:
            del AUTO_IMPORT_FLIGHTS[key]


def _auto_import_from_kobo(store: SnapshotStore, status: dict[str, Any]) -> dict[str, Any]:
    latest = store.latest()
    latest_payload = latest.__dict__ if latest else None
    result = {
        "imported": False,
        "reason": "not_mounted",
        "snapshot": latest_payload,
        "device": status,
        "covers_changed": False,
    }

    if not status["mounted"]:
        return result
    if not status["selected_path"]:
        result["reason"] = "access_blocked" if status["permission_error"] else "database_missing"
        return result

    source = Path(status["selected_path"])
    with AUTO_IMPORT_LOCK, index_lock(store.root / ".device-operation"):
        registry = DeviceRegistry(store.root)
        device = resolve_auto_import_device(store, registry, Path(status["mount_path"]), source)
        if device is None:
            result["reason"] = "device_unassigned"
            return result
        with tempfile.TemporaryDirectory(prefix="kostats-auto-import-") as tmp_dir:
            prepared = Path(tmp_dir) / "statistics.sqlite3"
            prepared_sidecars = Path(tmp_dir) / "sidecars.json"
            try:
                copy_sqlite_database(source, prepared)
            except sqlite3.DatabaseError as exc:
                raise ImportError(f"Selected file is not a readable SQLite database: {source}") from exc

            sidecar_snapshot = build_sidecar_snapshot(Path(status["mount_path"]))
            try:
                result["covers_changed"] = populate_cover_cache(
                    Path(status["mount_path"]), sidecar_snapshot["records"], store.root
                )
            except Exception as exc:
                record("operation", "covers.populate", outcome="error", exception_type=type(exc).__name__)
            sidecar_payload = serialize_sidecar_snapshot(sidecar_snapshot)
            prepared_sidecars.write_bytes(sidecar_payload)
            prepared_sidecar_hash = sidecar_snapshot_hash(sidecar_payload)
            prepared_hash = combined_content_hash(hash_file(prepared), prepared_sidecar_hash)
            latest = latest_auto_import_snapshot(store, str(device["id"]))
            latest_hash = store.snapshot_content_hash(latest)
            if latest_hash == prepared_hash:
                result["reason"] = "unchanged"
                result["snapshot"] = latest.__dict__ if latest else None
                return result

            meta = store.import_snapshot_copy(
                prepared,
                source_kind="kobo-auto",
                source_path=status["selected_path"],
                content_hash=prepared_hash,
                sidecar_source=prepared_sidecars,
                sidecar_hash=prepared_sidecar_hash,
                device=device,
            )

    logger.info("Auto-imported Kobo snapshot %s", meta.id)
    return {
        "imported": True,
        "reason": "changed",
        "snapshot": meta.__dict__,
        "device": status,
        "covers_changed": result["covers_changed"],
    }
