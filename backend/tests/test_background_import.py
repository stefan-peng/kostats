from __future__ import annotations

import asyncio
import threading
from concurrent.futures import Future

from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient

import backend.app.device as device
import backend.app.main as main
from backend.app import schemas
from backend.app.device import auto_import_from_kobo
from backend.app.storage import SnapshotStore
from backend.tests.test_storage_device import add_reading_row, create_db, register_auto_import_device


def no_device_result():
    return {"device": {"selected_path": None}, "snapshot": None, "imported": False, "reason": "not_mounted"}


def test_device_status_shares_sync_state_and_rejects_match_for_other_mount(monkeypatch):
    status = {"mount_path": "/kobo", "mounted": True, "database_found": True,
              "selected_path": "/kobo/stats", "permission_error": None, "candidates": []}
    monkeypatch.setattr(main, "device_status", lambda: status.copy())
    monkeypatch.setattr(main.app.state, "background_import", {
        "selected_path": "/kobo/stats", "matches_device": True, "revision": 3, "error": None,
    }, raising=False)
    result = schemas.DeviceStatus.model_validate(main.get_device_status())
    assert result.background_import.matches_device
    assert result.background_import.revision == 3
    status["selected_path"] = "/other-kobo/stats"
    assert not main.get_device_status()["background_import"]["matches_device"]


def test_imports_and_detects_changes_without_any_requests(monkeypatch, tmp_path):
    volume = tmp_path / "KOBOeReader"
    db_path = volume / ".adds/koreader/settings/statistics.sqlite3"
    create_db(db_path)
    add_reading_row(db_path, book_id=1, title="Dune", duration=1200)
    store = SnapshotStore(tmp_path / "data")
    register_auto_import_device(store, volume)
    unchanged = threading.Event()
    changed = threading.Event()

    def check(store):
        result = auto_import_from_kobo(store, volume)
        if result["reason"] == "unchanged":
            unchanged.set()
        if len(store.list_snapshots()) == 2:
            changed.set()
        return result

    monkeypatch.setattr(main, "store", lambda: store)
    monkeypatch.setattr(main, "auto_import_from_kobo", check)
    monkeypatch.setattr(main, "AUTO_IMPORT_INTERVAL_SECONDS", 0.01)
    # Starting the backend lifespan is enough: no client requests trigger imports.
    with TestClient(main.app):
        assert unchanged.wait(5)
        assert len(store.list_snapshots()) == 1
        add_reading_row(db_path, book_id=2, title="Kindred", duration=900)
        assert changed.wait(5)
    assert len(store.list_snapshots()) == 2


def test_two_tabs_share_background_scan_while_api_stays_responsive(monkeypatch, tmp_path):
    volume = tmp_path / "KOBOeReader"
    create_db(volume / ".adds/koreader/settings/statistics.sqlite3")
    store = SnapshotStore(tmp_path / "data")
    register_auto_import_device(store, volume)
    status = device.device_status(volume)
    entered = threading.Event()
    joined = threading.Event()
    release = threading.Event()
    join_lock = threading.Lock()
    joins = 0
    scans = 0
    scan = device._auto_import_from_kobo

    class TrackedFuture(Future):
        def result(self, *args, **kwargs):
            nonlocal joins
            with join_lock:
                joins += 1
                if joins == 2:
                    joined.set()
            return super().result(*args, **kwargs)

    def slow_scan(*args):
        nonlocal scans
        scans += 1
        entered.set()
        assert release.wait(5)
        return scan(*args)

    monkeypatch.setattr(main, "store", lambda: store)
    monkeypatch.setattr(device, "device_status", lambda volume=None: status)
    monkeypatch.setattr(device, "Future", TrackedFuture)
    monkeypatch.setattr(device, "_auto_import_from_kobo", slow_scan)

    async def run():
        async with main.lifespan(main.app):
            assert await asyncio.to_thread(entered.wait, 5)
            async with AsyncClient(transport=ASGITransport(app=main.app), base_url="http://localhost") as client:
                tabs = [asyncio.create_task(client.post("/api/import/kobo/auto")) for _ in range(2)]
                try:
                    assert await asyncio.to_thread(joined.wait, 5)
                    response = await asyncio.wait_for(client.get("/api/snapshots"), 2)
                    assert response.status_code == 200
                    assert response.json()["snapshots"] == []
                finally:
                    release.set()
                    responses = await asyncio.gather(*tabs)
                assert all(response.status_code == 200 for response in responses)
                assert responses[0].json()["snapshot"]["id"] == responses[1].json()["snapshot"]["id"]

    try:
        asyncio.run(run())
    finally:
        release.set()
    assert scans == 1
    assert len(store.list_snapshots()) == 1


def test_failed_background_check_is_logged_and_retried(monkeypatch, caplog):
    recovered = threading.Event()
    calls = []

    def check(store):
        calls.append(store)
        if len(calls) == 1:
            raise OSError("device disconnected during copy")
        recovered.set()
        return no_device_result()

    monkeypatch.setattr(main, "store", lambda: None)
    monkeypatch.setattr(main, "auto_import_from_kobo", check)
    monkeypatch.setattr(main, "AUTO_IMPORT_INTERVAL_SECONDS", 0.01)
    with TestClient(main.app):
        assert recovered.wait(5)
    assert "Background Kobo import failed" in caplog.text
    assert "device disconnected during copy" in caplog.text


def test_import_does_not_block_event_loop_and_shutdown_finishes_scan(monkeypatch):
    started = threading.Event()
    release = threading.Event()
    finished = threading.Event()

    def check(store):
        started.set()
        assert release.wait(5)
        finished.set()
        return no_device_result()

    monkeypatch.setattr(main, "store", lambda: None)
    monkeypatch.setattr(main, "auto_import_from_kobo", check)

    async def run():
        context = main.lifespan(main.app)
        await context.__aenter__()
        shutdown = None
        try:
            assert await asyncio.to_thread(started.wait, 5)
            shutdown = asyncio.create_task(context.__aexit__(None, None, None))
            await asyncio.sleep(0)
            assert not shutdown.done()
        finally:
            release.set()
            if shutdown is None:
                await context.__aexit__(None, None, None)
            else:
                await asyncio.wait_for(shutdown, 5)
        assert finished.is_set()
        assert not any(task.get_name() == "kobo-auto-import" for task in asyncio.all_tasks())

    asyncio.run(run())
