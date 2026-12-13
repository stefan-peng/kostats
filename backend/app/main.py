from __future__ import annotations

import asyncio
import logging
import os
import tempfile
import threading
from contextlib import asynccontextmanager
from datetime import datetime
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .diagnostics import RequestDiagnostics
from .backups import RecoveryBackupStore
from .covers import cover_url_for_md5s, load_cover_manifest, resolve_cover_asset
from .devices import DeviceRegistry, normalized_label
from .device import auto_import_from_kobo, device_status, import_from_kobo
from .errors import BackupError, ImportError, UnsupportedSchemaError
from .file_cache import file_fingerprint
from .sqlite_stats import SnapshotMeta, aggregate_dashboards, build_dashboard, empty_dashboard
from .storage import SnapshotStore, hash_file
from . import schemas
from .request_security import LocalRequestSecurity, MAX_UPLOAD_BYTES


logger = logging.getLogger(__name__)
AUTO_IMPORT_INTERVAL_SECONDS = 15
BACKGROUND_IMPORT_STATE_LOCK = threading.Lock()


def check_kobo() -> dict:
    try:
        result = auto_import_from_kobo(store())
    except Exception as exc:
        with BACKGROUND_IMPORT_STATE_LOCK:
            previous = getattr(app.state, "background_import", {"revision": 0, "selected_path": None})
            app.state.background_import = {**previous, "matches_device": False, "error": str(exc)}
        raise
    with BACKGROUND_IMPORT_STATE_LOCK:
        previous = getattr(app.state, "background_import", {"revision": 0})
        snapshot_id = result["snapshot"]["id"] if result["snapshot"] else None
        app.state.background_import = {
            "snapshot_id": snapshot_id,
            "selected_path": result["device"]["selected_path"],
            "matches_device": result["snapshot"] is not None and result["reason"] in {"changed", "unchanged"},
            "revision": previous["revision"] + int(
                result.get("covers_changed", False) or snapshot_id != previous.get("snapshot_id")
            ),
            "error": None,
        }
    return result


async def poll_kobo(stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            # Device scans and snapshot copies must not block API requests.
            await asyncio.to_thread(check_kobo)
        except Exception:
            logger.exception("Background Kobo import failed; retrying on the next check")
        try:
            await asyncio.wait_for(stop.wait(), timeout=AUTO_IMPORT_INTERVAL_SECONDS)
        except TimeoutError:
            pass


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.background_import = {"selected_path": None, "matches_device": False, "revision": 0, "error": None}
    stop = asyncio.Event()
    task = asyncio.create_task(poll_kobo(stop), name="kobo-auto-import")
    try:
        yield
    finally:
        # Wake idle polling immediately, but let an active snapshot finish safely.
        stop.set()
        await task


app = FastAPI(title="kostats", version="0.1.0", lifespan=lifespan)
app.add_middleware(RequestDiagnostics)
frontend_origins = ["http://127.0.0.1:5173", "http://localhost:5173"]
if configured_origin := os.environ.get("KOSTATS_FRONTEND_ORIGIN"):
    frontend_origins.append(configured_origin)
app.add_middleware(
    CORSMiddleware,
    allow_origins=frontend_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(
    LocalRequestSecurity,
    frontend_origins=frontend_origins,
    serve_origin=os.environ.get("KOSTATS_SERVE_ORIGIN"),
)


def store() -> SnapshotStore:
    return SnapshotStore()


def backup_store() -> RecoveryBackupStore:
    return RecoveryBackupStore(store().root)


def device_registry() -> DeviceRegistry:
    return DeviceRegistry(store().root)


@lru_cache(maxsize=128)
def cached_snapshot_hash(path: Path, fingerprint: tuple) -> str:
    return hash_file(path)


def snapshot_cache_fingerprint(snapshot: SnapshotMeta) -> tuple:
    fingerprint: list[object] = []
    for value in (snapshot.path, snapshot.sidecar_path):
        if value is None:
            continue
        path = Path(value).absolute()
        identity = file_fingerprint(path)
        fingerprint.extend((str(path), identity, cached_snapshot_hash(path, identity)))
    return tuple(fingerprint)


def current_local_date() -> str:
    return datetime.now().astimezone().date().isoformat()


# Keep the active devices warm without retaining dozens of historical libraries.
@lru_cache(maxsize=4)
def cached_dashboard(snapshot: SnapshotMeta, fingerprint: tuple, today: str, include_all_sessions: bool = False) -> dict:
    return build_dashboard(
        Path(snapshot.path),
        snapshot,
        today=datetime.strptime(today, "%Y-%m-%d").date(),
        include_all_sessions=include_all_sessions,
    )


def dashboard_for_snapshot(snapshot: SnapshotMeta, *, include_all_sessions: bool = False) -> dict:
    return cached_dashboard(
        snapshot,
        snapshot_cache_fingerprint(snapshot),
        current_local_date(),
        include_all_sessions,
    )


def with_cover_urls(dashboard: dict) -> dict:
    root = store().root
    manifest = load_cover_manifest(root)
    for collection in (dashboard.get("books", []), dashboard.get("recent_books", [])):
        for book in collection:
            book["cover_url"] = cover_url_for_md5s(root, book.get("source_md5s", []), manifest=manifest)
    return dashboard


def known_device_rows() -> list[dict]:
    return [*store().list_snapshots(), *backup_store().list_backups()]


class RestoreRequest(BaseModel):
    target_token: str | None = None
    confirmed: bool = False
    restore_optional_extensions: bool = False


class DeviceUpdateRequest(BaseModel):
    label: str


class DeviceAssignmentRequest(BaseModel):
    device_id: str | None = None
    new_device_label: str | None = None


def resolve_assigned_device(
    assignment: DeviceAssignmentRequest | None,
    *,
    default: dict | None = None,
    source: str = "manual",
) -> dict | None:
    if assignment is None:
        return default
    registry = device_registry()
    if assignment.device_id:
        device = registry.resolve(assignment.device_id)
        if device is None:
            known = next((row for row in known_device_rows() if row.get("device_id") == assignment.device_id), None)
            if known is not None:
                device = registry.upsert(
                    device_id=assignment.device_id,
                    label=known.get("device_label") or assignment.device_id,
                    model=known.get("device_model"),
                    koreader_version=known.get("koreader_version"),
                    source=known.get("source") or source,
                    label_source="manual",
                )
        if device is None:
            raise HTTPException(status_code=404, detail=f"Device not found: {assignment.device_id}")
        return device
    if assignment.new_device_label and assignment.new_device_label.strip():
        label_key = normalized_label(assignment.new_device_label)
        known = next(
            (
                row
                for row in known_device_rows()
                if normalized_label(row.get("device_label")) == label_key and row.get("device_id")
            ),
            None,
        )
        if known is not None:
            return registry.upsert(
                device_id=known["device_id"],
                label=known.get("device_label") or assignment.new_device_label,
                model=known.get("device_model"),
                koreader_version=known.get("koreader_version"),
                source=known.get("source") or source,
                label_source="manual",
            )
        device = registry.create_manual(assignment.new_device_label, source=source)
        if device is None:
            raise HTTPException(status_code=400, detail="Device label is required.")
        return device
    return default


def raw_device_summaries(snapshot_rows: list[dict], backup_rows: list[dict]) -> dict[str, dict]:
    devices = {item["id"]: item for item in device_registry().list_devices()}
    for row in [*snapshot_rows, *backup_rows]:
        device_id = row.get("device_id")
        if not device_id or device_id in devices:
            continue
        devices[device_id] = {
            "id": device_id,
            "label": row.get("device_label") or device_id,
            "model": row.get("device_model"),
            "source": row.get("source") or "legacy",
            "first_seen": row.get("imported_at") or row.get("created_at"),
            "last_seen": row.get("imported_at") or row.get("created_at"),
        }
    return devices


def display_device_label(value: object) -> str:
    return " ".join(str(value or "").split())


def device_label_display_score(label: str) -> tuple[int, int]:
    return (sum(1 for char in label if char.isupper()), -len(label))


GENERIC_DEVICE_LABEL_KEYS = {
    normalized_label("Kobo device"),
    normalized_label("Primary Kobo"),
    normalized_label("Uploaded databases"),
}


def effective_device_group_key(device: dict, label: str) -> str:
    label_key = normalized_label(label)
    if label_key and label_key not in GENERIC_DEVICE_LABEL_KEYS and label_key != normalized_label(device["id"]):
        return f"label:{label_key}"
    return f"device:{device['id']}"


def effective_device_groups(snapshot_rows: list[dict], backup_rows: list[dict]) -> tuple[list[dict], dict[str, dict]]:
    devices = raw_device_summaries(snapshot_rows, backup_rows)
    grouped: dict[str, dict] = {}
    snapshots_by_device: dict[str, list[dict]] = {}
    backups_by_device: dict[str, list[dict]] = {}
    for row in snapshot_rows:
        if device_id := row.get("device_id"):
            snapshots_by_device.setdefault(device_id, []).append(row)
    for row in backup_rows:
        if device_id := row.get("device_id"):
            backups_by_device.setdefault(device_id, []).append(row)

    for device in sorted(devices.values(), key=lambda item: (item.get("label") or item["id"], item["id"])):
        label = display_device_label(device.get("label") or device["id"]) or device["id"]
        key = effective_device_group_key(device, label)
        group = grouped.setdefault(
            key,
            {
                **device,
                "id": device["id"],
                "label": label,
                "device_ids": [],
                "snapshot_count": 0,
                "backup_count": 0,
                "last_snapshot_at": None,
                "last_backup_at": None,
            },
        )
        if device_label_display_score(label) > device_label_display_score(group["label"]):
            group["label"] = label
        group["device_ids"].append(device["id"])
        group["model"] = group.get("model") or device.get("model")
        group["koreader_version"] = group.get("koreader_version") or device.get("koreader_version")

    group_by_raw_id: dict[str, dict] = {}
    for group in grouped.values():
        raw_ids = set(group["device_ids"])
        device_snapshots = [row for raw_id in raw_ids for row in snapshots_by_device.get(raw_id, [])]
        device_backups = [row for raw_id in raw_ids for row in backups_by_device.get(raw_id, [])]
        group["snapshot_count"] = len(device_snapshots)
        group["backup_count"] = len(device_backups)
        group["last_snapshot_at"] = max((row["imported_at"] for row in device_snapshots), default=None)
        group["last_backup_at"] = max((row["created_at"] for row in device_backups), default=None)
        for raw_id in raw_ids:
            group_by_raw_id[raw_id] = group

    summaries = sorted(grouped.values(), key=lambda item: item.get("label") or item["id"])
    return summaries, group_by_raw_id


def effective_device_ids(device_id: str, snapshot_rows: list[dict], backup_rows: list[dict]) -> set[str]:
    if not device_id or device_id == "all":
        return set()
    summaries, group_by_raw_id = effective_device_groups(snapshot_rows, backup_rows)
    if device_id in group_by_raw_id:
        return set(group_by_raw_id[device_id]["device_ids"])
    group = next((item for item in summaries if item["id"] == device_id), None)
    return set(group["device_ids"]) if group else {device_id}


def with_effective_device(row: dict, group_by_raw_id: dict[str, dict]) -> dict:
    group = group_by_raw_id.get(row.get("device_id"))
    if group is None:
        return row
    return {
        **row,
        "device_id": group["id"],
        "device_label": group["label"],
        "device_model": group.get("model"),
    }


def latest_effective_snapshots(snapshot_rows: list[dict], backup_rows: list[dict]) -> list[SnapshotMeta]:
    _, group_by_raw_id = effective_device_groups(snapshot_rows, backup_rows)
    latest: dict[str, dict] = {}
    for row in snapshot_rows:
        group = group_by_raw_id.get(row.get("device_id"))
        effective_id = group["id"] if group else row.get("device_id")
        if effective_id and effective_id not in latest:
            latest[effective_id] = row
    return [SnapshotMeta(**with_effective_device(row, group_by_raw_id)) for row in latest.values()]


@app.get("/api/device/status", response_model=schemas.DeviceStatus, response_model_exclude_unset=True)
def get_device_status() -> dict:
    status = device_status()
    background = getattr(app.state, "background_import", None)
    if background is not None:
        status["background_import"] = {
            **background,
            "matches_device": background["matches_device"] and status.get("selected_path") == background["selected_path"],
        }
    return status


@app.get("/api/devices", response_model=schemas.DevicesResponse, response_model_exclude_unset=True)
def get_devices() -> dict:
    snapshot_rows = store().list_snapshots()
    backup_rows = backup_store().list_backups()
    summaries, _ = effective_device_groups(snapshot_rows, backup_rows)
    return {"devices": summaries}


@app.patch("/api/devices/{device_id}", response_model=schemas.DeviceResponse, response_model_exclude_unset=True)
def patch_device(device_id: str, request: DeviceUpdateRequest) -> dict:
    registry = device_registry()
    snapshot_rows = store().list_snapshots()
    backup_rows = backup_store().list_backups()
    target_ids = effective_device_ids(device_id, snapshot_rows, backup_rows) or {device_id}
    renamed: list[dict] = []
    for target_id in sorted(target_ids):
        device = registry.rename(target_id, request.label)
        if device is not None:
            renamed.append(device)
            continue
        known = next((row for row in [*snapshot_rows, *backup_rows] if row.get("device_id") == target_id), None)
        if known is not None:
            registry.upsert(
                device_id=target_id,
                label=known.get("device_label") or target_id,
                model=known.get("device_model"),
                koreader_version=known.get("koreader_version"),
                source=known.get("source") or "legacy",
                label_source="manual",
            )
            device = registry.rename(target_id, request.label)
            if device is not None:
                renamed.append(device)
    if not renamed:
        raise HTTPException(status_code=404, detail=f"Device not found: {device_id}")
    cached_dashboard.cache_clear()
    return {"device": renamed[0]}


@app.post("/api/import/kobo", response_model=schemas.ImportResponse, response_model_exclude_unset=True)
def post_import_kobo(request: DeviceAssignmentRequest | None = None) -> dict:
    try:
        result = import_from_kobo(store(), device=resolve_assigned_device(request, source="kobo"))
        snapshot = SnapshotMeta(**result["snapshot"])
        result["dashboard"] = with_cover_urls(build_dashboard(Path(snapshot.path), snapshot))
        return result
    except ImportError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except UnsupportedSchemaError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/import/kobo/auto", response_model=schemas.AutoImportResult, response_model_exclude_unset=True)
def post_auto_import_kobo() -> dict:
    try:
        return check_kobo()
    except ImportError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except UnsupportedSchemaError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/import/upload", response_model=schemas.ImportResponse, response_model_exclude_unset=True)
# FastAPI runs sync endpoints in its worker pool, including file I/O and dashboard builds.
def post_import_upload(
    file: UploadFile = File(...),
    device_id: str | None = Form(default=None),
    new_device_label: str | None = Form(default=None),
) -> dict:
    suffix = Path(file.filename or "statistics.sqlite3").suffix or ".sqlite3"
    tmp_path = None
    try:
        if file.size is not None and file.size > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="Database upload is too large.")
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as handle:
            tmp_path = Path(handle.name)
            copied = 0
            while chunk := file.file.read(1024 * 1024):
                copied += len(chunk)
                if copied > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="Database upload is too large.")
                handle.write(chunk)

        assignment = DeviceAssignmentRequest(device_id=device_id, new_device_label=new_device_label)
        if not assignment.device_id and not (assignment.new_device_label and assignment.new_device_label.strip()):
            raise HTTPException(status_code=400, detail="Choose an existing device or enter a device name before uploading.")
        meta = store().import_file(
            tmp_path,
            source_kind="upload",
            source_path=file.filename,
            device=resolve_assigned_device(
                assignment,
                source="upload",
            ),
        )
        return {
            "snapshot": meta.__dict__,
            "dashboard": build_dashboard(Path(meta.path), meta),
        }
    except ImportError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except UnsupportedSchemaError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        if tmp_path is not None:
            try:
                os.unlink(tmp_path)
            except FileNotFoundError:
                pass


@app.get("/api/snapshots", response_model=schemas.SnapshotsResponse, response_model_exclude_unset=True)
def get_snapshots(device_id: str = "all") -> dict:
    snapshot_rows = store().list_snapshots()
    backup_rows = backup_store().list_backups()
    _, group_by_raw_id = effective_device_groups(snapshot_rows, backup_rows)
    if device_id and device_id != "all":
        ids = effective_device_ids(device_id, snapshot_rows, backup_rows)
        snapshot_rows = [snapshot for snapshot in snapshot_rows if snapshot.get("device_id") in ids]
    return {"snapshots": [with_effective_device(snapshot, group_by_raw_id) for snapshot in snapshot_rows]}


@app.patch("/api/snapshots/{snapshot_id}/device", response_model=schemas.SnapshotResponse, response_model_exclude_unset=True)
def patch_snapshot_device(snapshot_id: str, request: DeviceAssignmentRequest) -> dict:
    device = resolve_assigned_device(request, source="manual")
    if device is None:
        raise HTTPException(status_code=400, detail="Device assignment is required.")
    snapshot = store().assign_device(snapshot_id, device)
    if snapshot is None:
        raise HTTPException(status_code=404, detail=f"Snapshot not found: {snapshot_id}")
    cached_dashboard.cache_clear()
    return {"snapshot": snapshot.__dict__}


@app.get("/api/backups", response_model=schemas.BackupsResponse, response_model_exclude_unset=True)
def get_backups(device_id: str = "all") -> dict:
    try:
        snapshot_rows = store().list_snapshots()
        backup_rows = backup_store().list_backups()
        _, group_by_raw_id = effective_device_groups(snapshot_rows, backup_rows)
        if device_id and device_id != "all":
            ids = effective_device_ids(device_id, snapshot_rows, backup_rows)
            backup_rows = [backup for backup in backup_rows if backup.get("device_id") in ids]
        return {"backups": [with_effective_device(backup, group_by_raw_id) for backup in backup_rows]}
    except BackupError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/backups/kobo", response_model=schemas.BackupResponse, response_model_exclude_unset=True)
def post_backup_kobo() -> dict:
    try:
        return backup_store().create_from_kobo()
    except BackupError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.get("/api/backups/{backup_id}/restore-preview", response_model=schemas.RestorePreview, response_model_exclude_unset=True)
def get_restore_preview(backup_id: str) -> dict:
    try:
        return backup_store().restore_preview(backup_id)
    except BackupError as exc:
        status_code = 404 if "not found" in str(exc).lower() else 409
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc


@app.post("/api/backups/{backup_id}/restore", response_model=schemas.RestoreResult, response_model_exclude_unset=True)
def post_restore_backup(backup_id: str, request: RestoreRequest) -> dict:
    try:
        return backup_store().restore(
            backup_id,
            confirmed=request.confirmed,
            target_token=request.target_token,
            restore_extensions=request.restore_optional_extensions,
        )
    except BackupError as exc:
        status_code = 404 if "not found" in str(exc).lower() else 409
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc


@app.get("/api/dashboard", response_model=schemas.Dashboard, response_model_exclude_unset=True)
def get_dashboard(snapshot_id: str = "latest", device_id: str = "all") -> dict:
    if snapshot_id in {"latest", "aggregate"}:
        if device_id and device_id != "all":
            snapshot_rows = store().list_snapshots()
            backup_rows = backup_store().list_backups()
            _, group_by_raw_id = effective_device_groups(snapshot_rows, backup_rows)
            ids = effective_device_ids(device_id, snapshot_rows, backup_rows)
            latest_by_effective_id: dict[str, dict] = {}
            for row in snapshot_rows:
                row_device_id = row.get("device_id")
                group = group_by_raw_id.get(row_device_id)
                effective_id = group["id"] if group else row_device_id
                if row_device_id in ids and effective_id and effective_id not in latest_by_effective_id:
                    latest_by_effective_id[effective_id] = row
            snapshots = [
                SnapshotMeta(**with_effective_device(row, group_by_raw_id))
                for row in latest_by_effective_id.values()
            ]
            if len(snapshots) > 1:
                try:
                    dashboards = [dashboard_for_snapshot(item, include_all_sessions=True) for item in snapshots]
                except FileNotFoundError as exc:
                    raise HTTPException(status_code=404, detail="Snapshot file is missing") from exc
                except UnsupportedSchemaError as exc:
                    raise HTTPException(status_code=422, detail=str(exc)) from exc
                return with_cover_urls(aggregate_dashboards(dashboards, snapshots=snapshots))
            snapshot = snapshots[0] if snapshots else None
        else:
            snapshot_rows = store().list_snapshots()
            backup_rows = backup_store().list_backups()
            snapshots = latest_effective_snapshots(snapshot_rows, backup_rows)
            try:
                dashboards = [dashboard_for_snapshot(snapshot, include_all_sessions=True) for snapshot in snapshots]
            except FileNotFoundError as exc:
                raise HTTPException(status_code=404, detail="Snapshot file is missing") from exc
            except UnsupportedSchemaError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc
            if not dashboards:
                return with_cover_urls(empty_dashboard())
            return with_cover_urls(aggregate_dashboards(dashboards, snapshots=snapshots))
    else:
        snapshot = store().resolve(snapshot_id)
    if snapshot is None:
        return with_cover_urls(empty_dashboard())
    try:
        return with_cover_urls(dashboard_for_snapshot(snapshot))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"Snapshot file is missing: {snapshot.id}") from exc
    except UnsupportedSchemaError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/covers/{asset_id}")
def get_cover(asset_id: str) -> FileResponse:
    path = resolve_cover_asset(store().root, asset_id)
    if path is None:
        raise HTTPException(status_code=404, detail="Cover not found")
    return FileResponse(
        path,
        media_type="image/webp",
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "ETag": f'"{asset_id}"',
        },
    )
