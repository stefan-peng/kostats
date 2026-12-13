import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App, { isTopStackedBarSegment, isVisibleStackedBarSegment } from "../src/App";
import { filterZeroTooltipPayload } from "../src/components/ui/chart";

const emptyDashboard = {
  has_data: false,
  snapshot: null,
  summary: {
    total_time_seconds: 0,
    total_time_label: "0m",
    reading_days: 0,
    books: 0,
    pages: 0,
    current_streak: 0,
    finished_books: 0,
    unread_books: 0,
    reading_books: 0,
    abandoned_books: 0,
    highlights: 0,
  },
  charts: {
    daily: [],
    monthly: [],
    top_books: [],
    calendar: {
      start_date: null,
      end_date: null,
      max_minutes: 0,
      total_days: 0,
      days: [],
    },
  },
  books: [],
  recent_books: [],
};

function readBlobText(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function calendarFixture(days: Array<{
  date: string;
  label: string;
  minutes: number;
  time_label: string;
  level: 1 | 2 | 3 | 4;
  book_ids?: string[];
}>) {
  return {
    start_date: days[0]?.date ?? null,
    end_date: days.at(-1)?.date ?? null,
    max_minutes: Math.max(0, ...days.map((day) => day.minutes)),
    total_days: days.length,
    days: days.map((day) => ({ ...day, book_ids: day.book_ids ?? [] })),
  };
}

const fullCalendar = calendarFixture([
  { date: "2024-01-01", label: "Jan 1, 2024", minutes: 900, time_label: "15h", level: 4 },
  { date: "2026-04-20", label: "Apr 20, 2026", minutes: 15, time_label: "15m", level: 1 },
  { date: "2026-04-21", label: "Apr 21, 2026", minutes: 20, time_label: "20m", level: 1 },
  { date: "2026-04-22", label: "Apr 22, 2026", minutes: 25, time_label: "25m", level: 2 },
  { date: "2026-04-23", label: "Apr 23, 2026", minutes: 30, time_label: "30m", level: 2 },
  { date: "2026-04-24", label: "Apr 24, 2026", minutes: 35, time_label: "35m", level: 2 },
  { date: "2026-04-25", label: "Apr 25, 2026", minutes: 40, time_label: "40m", level: 2 },
  { date: "2026-04-26", label: "Apr 26, 2026", minutes: 45, time_label: "45m", level: 2 },
  { date: "2026-04-27", label: "Apr 27, 2026", minutes: 50, time_label: "50m", level: 3 },
  { date: "2026-04-28", label: "Apr 28, 2026", minutes: 55, time_label: "55m", level: 3 },
  { date: "2026-04-29", label: "Apr 29, 2026", minutes: 60, time_label: "1h", level: 3 },
  { date: "2026-04-30", label: "Apr 30, 2026", minutes: 65, time_label: "1h 05m", level: 3 },
  { date: "2026-05-01", label: "May 1, 2026", minutes: 70, time_label: "1h 10m", level: 3 },
  { date: "2026-05-02", label: "May 2, 2026", minutes: 75, time_label: "1h 15m", level: 4 },
  { date: "2026-05-03", label: "May 3, 2026", minutes: 80, time_label: "1h 20m", level: 4 },
  {
    date: "2026-05-04",
    label: "May 4, 2026",
    minutes: 90,
    time_label: "1h 30m",
    level: 4,
    book_ids: ["1", "2"],
  },
]);

const populatedDashboard = {
  has_data: true,
  snapshot: {
    id: "20260531T120000Z",
    imported_at: "2026-05-31T12:00:00Z",
    source: "upload",
    source_path: "statistics.sqlite3",
    path: "/tmp/statistics.sqlite3",
    file_size: 4096,
    user_version: 24,
    schema_version: "24",
    device_id: "primary-kobo",
    device_label: "Primary Kobo",
    device_model: "Kobo_monza",
  },
  summary: {
    total_time_seconds: 5400,
    total_time_label: "1h 30m",
    reading_days: 15,
    books: 1,
    pages: 8,
    current_streak: 2,
    finished_books: 1,
    unread_books: 0,
    reading_books: 1,
    abandoned_books: 0,
    highlights: 2,
  },
  charts: {
    daily: [{ date: "2026-05-30", label: "May 30", minutes: 90, pages: 8 }],
    monthly: [{ month: "2026-05", label: "May 26", hours: 1.5, pages: 8 }],
    top_books: [{ id: "1", title: "Piranesi", hours: 1.5 }],
    calendar: fullCalendar,
  },
  insights: {
    sessions: {
      available: true,
      total: 2,
      average_active_seconds: 2700,
      longest_active_seconds: 3600,
      recent: [
        {
          started_at: "2026-05-31T10:00:00Z",
          ended_at: "2026-05-31T11:00:00Z",
          active_seconds: 2700,
          elapsed_seconds: 3600,
          event_count: 8,
          coverage_percent: 4,
          pages: 8,
          book_ids: ["1"],
          book_count: 1,
        },
      ],
    },
  },
  books: [
    {
      id: "1",
      title: "Piranesi",
      authors: "Susanna Clarke",
      last_open: "2026-05-31T12:00:00Z",
      time_seconds: 5400,
      time_label: "1h 30m",
      pace_seconds_per_page: 675,
      pace_seconds_per_percent: 1350,
      estimated_remaining_seconds: 81000,
      pages: 8,
      max_page: 80,
      total_pages: 200,
      progress: 40,
      percent_finished: 0.4,
      status: "reading",
      status_modified: "2026-05-31",
      highlight_count: 2,
      note_count: 0,
      series: "",
      series_index: null,
      language: "en",
      metadata_available: true,
      source_book_ids: ["1", "4"],
      source_md5s: ["piranesi-a", "piranesi-b"],
      cover_url: "/api/covers/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      merged_count: 2,
      recent_sessions: [
        {
          started_at: "2026-05-31T10:00:00Z",
          ended_at: "2026-05-31T11:00:00Z",
          active_seconds: 2700,
          elapsed_seconds: 3600,
          event_count: 8,
          coverage_percent: 4,
          pages: 8,
          book_ids: ["1"],
          book_count: 1,
        },
      ],
    },
    {
      id: "2",
      title: "A Wizard of Earthsea",
      authors: "Ursula K. Le Guin",
      last_open: "2026-05-28T10:00:00Z",
      time_seconds: 7200,
      time_label: "2h 00m",
      pages: 34,
      max_page: 180,
      total_pages: 180,
      progress: 100,
      percent_finished: 0.75,
      status: "complete",
      status_modified: "2026-05-28",
      highlight_count: 0,
      note_count: 0,
      series: "Earthsea Cycle",
      series_index: 1,
      language: "en",
      metadata_available: true,
      source_book_ids: ["2"],
      source_md5s: ["earthsea-md5"],
      cover_url: null,
      merged_count: 1,
    },
    {
      id: "3",
      title: "Notes on a Small Planet",
      authors: "Unknown author",
      last_open: null,
      time_seconds: 600,
      time_label: "10m",
      pages: 2,
      max_page: null,
      total_pages: null,
      progress: 20,
      percent_finished: null,
      status: null,
      status_modified: null,
      highlight_count: 0,
      note_count: 0,
      series: "",
      series_index: null,
      language: "",
      metadata_available: false,
      source_book_ids: ["3"],
      source_md5s: [],
      cover_url: null,
      merged_count: 1,
    },
  ],
  recent_books: [
    {
      id: "1",
      title: "Piranesi",
      authors: "Susanna Clarke",
      last_open: "2026-05-31T12:00:00Z",
      time_seconds: 5400,
      time_label: "1h 30m",
      pages: 8,
      max_page: 80,
      total_pages: 200,
      progress: 40,
      percent_finished: 0.4,
      status: "reading",
      status_modified: "2026-05-31",
      highlight_count: 2,
      note_count: 0,
      series: "",
      series_index: null,
      language: "en",
      metadata_available: true,
      source_book_ids: ["1", "4"],
      source_md5s: ["piranesi-a", "piranesi-b"],
      cover_url: "/api/covers/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      merged_count: 2,
    },
  ],
};

const olderSnapshot = {
  ...populatedDashboard.snapshot,
  id: "20260501T090000Z",
  imported_at: "2026-05-01T09:00:00Z",
  source_path: "older-statistics.sqlite3",
  path: "/tmp/older-statistics.sqlite3",
  device_id: "travel-kobo",
  device_label: "Travel Kobo",
  device_model: "Kobo_libra",
};

const olderDashboard = {
  ...populatedDashboard,
  snapshot: olderSnapshot,
  summary: {
    ...populatedDashboard.summary,
    total_time_seconds: 1800,
    total_time_label: "30m",
    reading_days: 1,
  },
  charts: {
    daily: [{ date: "2026-05-01", label: "May 1", minutes: 30 }],
    monthly: [{ month: "2026-05", label: "May 26", hours: 0.5 }],
    top_books: [{ id: "2", title: "Older Book", hours: 0.5 }],
    calendar: calendarFixture([
      { date: "2026-05-01", label: "May 1, 2026", minutes: 30, time_label: "30m", level: 4 },
    ]),
  },
  recent_books: [
    {
      ...populatedDashboard.recent_books[0],
      id: "2",
      title: "Older Book",
      last_open: "2026-05-01T09:00:00Z",
      time_seconds: 1800,
      time_label: "30m",
      progress: 10,
    },
  ],
};

const autoSnapshot = {
  ...populatedDashboard.snapshot,
  id: "20260601T120000Z",
  imported_at: "2026-06-01T12:00:00Z",
  source: "kobo-auto",
  source_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
  path: "/tmp/auto-statistics.sqlite3",
};

const autoDashboard = {
  ...populatedDashboard,
  snapshot: autoSnapshot,
};

const windowsAutoSnapshot = {
  ...autoSnapshot,
  source_path: "E:\\.adds\\koreader\\settings\\statistics.sqlite3",
};

const recoveryBackup = {
  id: "20260610T120000Z",
  format_version: 2,
  created_at: "2026-06-10T12:00:00Z",
  source: "kobo",
  source_mount: "/Volumes/KOBOeReader",
  archive_path: "/tmp/20260610T120000Z.zip",
  archive_size: 8192,
  content_hash: "backup-hash",
  koreader_version: "v2026.03",
  device_id: "primary-kobo",
  device_label: "Primary Kobo",
  device_model: "Kobo_monza",
  document_metadata_folder: "doc",
  credentials_included: true,
  counts: {
    sidecars: 3,
    settings: 4,
    databases: 2,
    dictionaries: 1,
    extensions: 2,
  },
};

const deviceSummary = {
  id: "primary-kobo",
  label: "Primary Kobo",
  model: "Kobo_monza",
  koreader_version: "v2026.03",
  source: "kobo",
  first_seen: "2026-06-01T12:00:00Z",
  last_seen: "2026-06-01T12:00:00Z",
  snapshot_count: 1,
  backup_count: 1,
  last_snapshot_at: "2026-06-01T12:00:00Z",
  last_backup_at: "2026-06-10T12:00:00Z",
};

const travelDeviceSummary = {
  id: "travel-kobo",
  label: "Travel Kobo",
  model: "Kobo_libra",
  koreader_version: "v2026.03",
  source: "kobo",
  first_seen: "2026-05-01T09:00:00Z",
  last_seen: "2026-05-01T09:00:00Z",
  snapshot_count: 1,
  backup_count: 0,
  last_snapshot_at: "2026-05-01T09:00:00Z",
  last_backup_at: null,
};

function mockFetch(handler: (url: string, init?: RequestInit) => unknown) {
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/devices")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ devices: [deviceSummary, travelDeviceSummary] }),
      });
    }
    const result = handler(url, init);
    if (result instanceof Response) return Promise.resolve(result);
    if (
      url.startsWith("/api/backups?")
      && (result === undefined || !(typeof result === "object" && result !== null && "backups" in result))
    ) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ backups: [] }),
      });
    }
    if (result instanceof Error) {
      return Promise.resolve({
        ok: false,
        status: 409,
        json: () => Promise.resolve({ detail: result.message }),
      });
    }
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve(result),
    });
  }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function stubSystemMedia({ dark = false, width = 1024 }: { dark?: boolean; width?: number } = {}) {
  const themeListeners = new Set<(event: MediaQueryListEvent) => void>();
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(width);
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query.includes("prefers-color-scheme")
        ? dark
        : query.includes("max-width")
          ? width <= Number(query.match(/max-width:\s*(\d+)px/)?.[1] ?? 0)
          : false;
    },
    media: query,
    onchange: null,
    addEventListener: vi.fn((_type, listener) => {
      if (query.includes("prefers-color-scheme")) themeListeners.add(listener);
    }),
    removeEventListener: vi.fn((_type, listener) => themeListeners.delete(listener)),
    addListener: vi.fn((listener) => {
      if (query.includes("prefers-color-scheme")) themeListeners.add(listener);
    }),
    removeListener: vi.fn((listener) => themeListeners.delete(listener)),
    dispatchEvent: vi.fn(),
  }));
  return (nextDark: boolean) => {
    dark = nextDark;
    act(() => {
      themeListeners.forEach((listener) => listener({ matches: dark } as MediaQueryListEvent));
    });
  };
}

async function selectRadixOption(label: string, option: string) {
  await userEvent.click(screen.getByRole("combobox", { name: label }));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

describe("App", () => {
  it("rounds the highest non-zero segment of a stacked bar", () => {
    const stackKeys = ["primary-kobo", "travel-kobo"];

    expect(isTopStackedBarSegment({ "primary-kobo": 30, "travel-kobo": 0 }, "primary-kobo", stackKeys, 30)).toBe(true);
    expect(isTopStackedBarSegment({ "primary-kobo": 30, "travel-kobo": 15 }, "primary-kobo", stackKeys, 30)).toBe(false);
    expect(isTopStackedBarSegment({ "primary-kobo": 30, "travel-kobo": 15 }, "travel-kobo", stackKeys, 15)).toBe(true);
  });

  it("hides stacked segments that are too small to render rounded corners", () => {
    const payload = { "primary-kobo": 30, "travel-kobo": 1 };

    expect(isVisibleStackedBarSegment(payload, "travel-kobo", 2)).toBe(false);
    expect(isTopStackedBarSegment(payload, "primary-kobo", ["primary-kobo", "travel-kobo"], 60)).toBe(true);
  });

  it("omits zero-minute devices from bar chart tooltips", () => {
    expect(filterZeroTooltipPayload([
      { name: "active", value: 30 },
      { name: "idle", value: 0 },
    ], true)).toEqual([{ name: "active", value: 30 }]);
  });

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.style.removeProperty("color-scheme");
    window.history.replaceState(null, "", window.location.pathname);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 5, 7, 12));
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    stubSystemMedia();
    if (!HTMLElement.prototype.hasPointerCapture) {
      HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
    }
    if (!HTMLElement.prototype.setPointerCapture) {
      HTMLElement.prototype.setPointerCapture = vi.fn();
    }
    if (!HTMLElement.prototype.releasePointerCapture) {
      HTMLElement.prototype.releasePointerCapture = vi.fn();
    }
    if (!HTMLElement.prototype.scrollIntoView) {
      HTMLElement.prototype.scrollIntoView = vi.fn();
    }
    vi.spyOn(console, "warn").mockImplementation((...args) => {
      if (String(args[0]).includes("width(0) and height(0) of chart")) return;
      console.info(...args);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows empty state before the first import", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [] };
      return emptyDashboard;
    });

    render(<App />);

    expect(await screen.findByText("No database yet")).toBeInTheDocument();
    expect(screen.getByText("Kobo not mounted")).toBeInTheDocument();
  });

  it("shows a persistent critical alert when no dashboard data can load", async () => {
    mockFetch(() => new Error("Backend connection refused"));

    render(<App />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Dashboard unavailable");
    expect(alert).toHaveTextContent("Dashboard data is unavailable");
    expect(alert).toHaveClass("text-destructive");
    expect(within(alert).getByText("Technical details")).toBeInTheDocument();
    expect(within(alert).getByText("Backend connection refused")).toBeInTheDocument();
  });

  it("shows Kobo permission problems as recoverable warnings with actions", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "H:\\",
          mounted: true,
          background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
          database_found: false,
          selected_path: null,
          permission_error: "Access denied while opening H:\\.adds\\koreader",
          candidates: [{ path: "H:\\.adds\\koreader", exists: true, readable: false, error: "Access denied" }],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);

    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent("Kobo access is blocked");
    expect(warning).toHaveClass("bg-warning/10");
    expect(within(warning).getByRole("button", { name: "Check access again" })).toBeInTheDocument();
    expect(within(warning).getByRole("button", { name: "Upload DB" })).toBeInTheDocument();
    expect(within(warning).getByText("Technical details")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Import / Export" }));
    const imports = within(screen.getByRole("region", { name: "Kobo import" }));
    expect(imports.getByRole("heading", { name: "Access issues" })).toBeInTheDocument();
    expect(imports.getByText("H:\\.adds\\koreader")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: /Settings/i }));
    expect(within(screen.getByRole("region", { name: "Devices" })).queryByText("Access issues")).not.toBeInTheDocument();
  });

  it("opens device assignment when uploading from the empty state", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [] };
      return emptyDashboard;
    });

    render(<App />);

    await screen.findByText("No database yet");
    const toolbar = within(screen.getByLabelText("Page toolbar"));
    expect(toolbar.getByText("Overview")).toBeInTheDocument();
    expect(toolbar.getByLabelText("Device filter")).toBeInTheDocument();
    expect(toolbar.queryByRole("button", { name: "Import from Kobo" })).not.toBeInTheDocument();
    expect(toolbar.queryByRole("button", { name: "Upload DB" })).not.toBeInTheDocument();
    const deviceBanner = within(screen.getByLabelText("Device import status"));
    expect(deviceBanner.queryByText("Import as")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Upload DB" }));

    const uploadDialog = await screen.findByRole("dialog");
    expect(within(uploadDialog).getByText("Choose which device this KOReader database belongs to.")).toBeInTheDocument();
    expect(within(uploadDialog).getByLabelText("Import device")).toHaveTextContent("Primary Kobo");
    expect(within(uploadDialog).getByRole("button", { name: /Upload DB/i })).toBeEnabled();

    await userEvent.click(within(uploadDialog).getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("link", { name: /Settings/i }));

    expect(screen.queryByLabelText("Import device")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Import / Export" }));
    expect(screen.getByLabelText("Import device")).toHaveTextContent("Auto-detected");
  });

  it("resets the content scroll on navigation and history changes while keeping the toolbar outside it", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return { mounted: false, database_found: false, candidates: [] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });
    render(<App />);
    await screen.findByText("Daily reading");
    const content = screen.getByRole("region", { name: "Page content" });
    expect(content).toHaveAttribute("tabindex", "0");
    expect(content).not.toContainElement(screen.getByLabelText("Page toolbar"));
    content.scrollTop = 400;
    await userEvent.click(screen.getByRole("link", { name: "Books" }));
    expect(content.scrollTop).toBe(0);
    content.scrollTop = 200;
    act(() => {
      window.history.replaceState(null, "", "#dashboard");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(content.scrollTop).toBe(0);
    expect(screen.getByLabelText("Page toolbar")).toHaveTextContent("Overview");
  });

  it.each(["Overview", "Books", "Calendar", "Snapshots", "Backups", "Settings", "Import / Export"])(
    "keeps import actions out of the %s toolbar", async (view) => {
      mockFetch((url) => {
        if (url.startsWith("/api/device/status")) return { mounted: false, database_found: false, candidates: [] };
        if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
        return populatedDashboard;
      });
      render(<App />);
      await screen.findByText("Daily reading");
      await userEvent.click(screen.getByRole("link", { name: view }));
      const toolbar = within(screen.getByLabelText("Page toolbar"));
      expect(toolbar.getByLabelText("Device filter")).toBeInTheDocument();
      expect(toolbar.queryByRole("button", { name: "Import from Kobo" })).not.toBeInTheDocument();
      expect(toolbar.queryByRole("button", { name: "Upload DB" })).not.toBeInTheDocument();
      if (view === "Import / Export") {
        expect(screen.getByRole("region", { name: "Kobo import" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Dashboard JSON" })).toBeEnabled();
        expect(screen.getByRole("button", { name: "Books CSV" })).toBeEnabled();
      } else {
        expect(screen.queryByRole("region", { name: "Kobo import" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Upload DB" })).not.toBeInTheDocument();
      }
    },
  );

  it("requires a name for a new import device and reuses its upload assignment", async () => {
    const mountedStatus = { mounted: true, background_import: { selected_path: null, matches_device: true, revision: 0, error: null }, database_found: true, permission_error: null, candidates: [] };
    let uploadBody: FormData | undefined;
    mockFetch((url, init) => {
      if (url.startsWith("/api/device/status")) return mountedStatus;
      if (url.startsWith("/api/import/kobo/auto")) return { imported: false, reason: "unchanged", snapshot: populatedDashboard.snapshot, device: mountedStatus };
      if (url.startsWith("/api/import/upload")) {
        uploadBody = init?.body as FormData;
        return { snapshot: populatedDashboard.snapshot, dashboard: populatedDashboard };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });
    render(<App />);
    await screen.findByText("Daily reading");
    await userEvent.click(screen.getByRole("link", { name: "Import / Export" }));
    await selectRadixOption("Import device", "New device");
    expect(screen.getByRole("button", { name: "Import from Kobo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Upload DB" })).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox", { name: "New device name" }), "Travel Kobo");
    expect(screen.getByRole("button", { name: "Import from Kobo" })).toBeEnabled();
    const picker = vi.spyOn(HTMLInputElement.prototype, "click");
    await userEvent.click(screen.getByRole("button", { name: "Upload DB" }));
    expect(picker).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [new File(["sqlite"], "statistics.sqlite3")] },
    });
    await waitFor(() => expect(screen.getByText("Database uploaded")).toBeInTheDocument());
    expect(uploadBody?.get("new_device_label")).toBe("Travel Kobo");
    expect(uploadBody?.get("device_id")).toBeNull();
  });

  it.each(["success", "failure"])("ignores a stale device refresh %s after switching devices", async (outcome) => {
    let resolvePrimary!: (value: unknown) => void;
    let rejectPrimary!: (reason: Error) => void;
    const delayedPrimary = new Promise((resolve, reject) => {
      resolvePrimary = resolve;
      rejectPrimary = reject;
    });
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return {
        mounted: false, database_found: false, selected_path: null,
        mount_path: null, permission_error: null, candidates: [],
      };
      if (url.startsWith("/api/snapshots")) return {
        snapshots: url.includes("device_id=travel-kobo") ? [olderSnapshot] : [populatedDashboard.snapshot],
      };
      if (url.startsWith("/api/dashboard") && url.includes("device_id=primary-kobo")) return delayedPrimary;
      if (url.startsWith("/api/dashboard") && url.includes("device_id=travel-kobo")) return olderDashboard;
      return populatedDashboard;
    });

    render(<App />);
    await screen.findByText("Recent books");
    await selectRadixOption("Device filter", "Primary Kobo");
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) =>
      String(url).startsWith("/api/dashboard") && String(url).includes("device_id=primary-kobo"),
    )).toBe(true));
    await selectRadixOption("Device filter", "Travel Kobo");
    await screen.findAllByText("Older Book");

    await act(async () => {
      if (outcome === "success") resolvePrimary(populatedDashboard);
      else rejectPrimary(new Error("Previous device request failed"));
    });

    expect(screen.getByLabelText("Device filter")).toHaveTextContent("Travel Kobo");
    expect(screen.getAllByText("Older Book").length).toBeGreaterThan(0);
    expect(screen.queryByText("Piranesi")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: /Snapshots/i }));
    const snapshotTable = within(screen.getByLabelText("Snapshots table"));
    expect(snapshotTable.getAllByRole("row")).toHaveLength(2);
    expect(snapshotTable.getByLabelText(`Device for ${olderSnapshot.id}`)).toHaveTextContent("Travel Kobo");
  });

  it("keeps the last successful dashboard when a new device read fails", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return { mounted: false, database_found: false, candidates: [] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      if (url.startsWith("/api/dashboard") && url.includes("device_id=travel-kobo")) return new Error("Travel device unavailable");
      return populatedDashboard;
    });
    render(<App />);
    await screen.findByText("Recent books");
    await selectRadixOption("Device filter", "Travel Kobo");
    expect(await screen.findByText("Showing existing data")).toBeInTheDocument();
    expect(screen.getAllByText("Piranesi").length).toBeGreaterThan(0);
    expect(screen.queryByText("No database yet")).not.toBeInTheDocument();
  });

  it("does not let a pre-import read replace the newly imported snapshot", async () => {
    let resolveOld!: (value: unknown) => void;
    const delayed = new Promise((resolve) => { resolveOld = resolve; });
    let reads = 0;
    let imported = false;
    const status = { mounted: true, background_import: { selected_path: null, matches_device: true, revision: 0, error: null }, database_found: true, permission_error: null, candidates: [] };
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return status;
      if (url.startsWith("/api/import/kobo/auto")) return { imported: false, reason: "unchanged", snapshot: imported ? autoSnapshot : populatedDashboard.snapshot, device: status };
      if (url === "/api/import/kobo") { imported = true; return { snapshot: autoSnapshot, dashboard: autoDashboard }; }
      if (url.startsWith("/api/snapshots")) return { snapshots: [imported ? autoSnapshot : populatedDashboard.snapshot] };
      if (url.startsWith("/api/dashboard")) { reads += 1; return reads === 2 ? delayed : imported ? autoDashboard : populatedDashboard; }
      return populatedDashboard;
    });
    render(<App />);
    await screen.findByText("Recent books");
    await userEvent.click(screen.getByRole("link", { name: "Import / Export" }));
    await userEvent.click(screen.getByRole("button", { name: /Refresh now/i }));
    await waitFor(() => expect(reads).toBe(2));
    await userEvent.click(screen.getByRole("button", { name: "Import from Kobo" }));
    await screen.findByText("Imported from Kobo");
    await act(async () => { resolveOld(populatedDashboard); });
    const banner = within(screen.getByLabelText("Device import status"));
    expect(banner.getByText(/Jun 1, 2026/)).toBeInTheDocument();
    expect(banner.queryByText(/May 31, 2026/)).not.toBeInTheDocument();
    expect(screen.queryByText("Showing existing data")).not.toBeInTheDocument();
  });

  it("keeps the selected device after manually uploading a snapshot", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: null,
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/import/upload")) {
        return { snapshot: populatedDashboard.snapshot, dashboard: populatedDashboard };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await screen.findByText("Recent books");
    await selectRadixOption("Device filter", "Travel Kobo");
    await waitFor(() => expect(screen.getByLabelText("Device filter")).toHaveTextContent("Travel Kobo"));

    await userEvent.click(screen.getByRole("link", { name: "Import / Export" }));
    await userEvent.click(screen.getByRole("button", { name: "Upload DB" }));
    const uploadDialog = await screen.findByRole("dialog", { name: "Upload DB" });
    await userEvent.click(within(uploadDialog).getByRole("button", { name: "Upload DB" }));
    const fileInput = document.querySelector('input[type="file"]');
    expect(fileInput).not.toBeNull();
    fireEvent.change(fileInput!, { target: { files: [new File(["sqlite"], "statistics.sqlite3")] } });

    await waitFor(() => expect(screen.getByText("Database uploaded")).toBeInTheDocument());
    expect(screen.getByLabelText("Device filter")).toHaveTextContent("Travel Kobo");
  });

  it("keeps the selected device after manually importing from Kobo", async () => {
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    mockFetch((url, init) => {
      if (url.startsWith("/api/device/status")) return mountedStatus;
      if (url.startsWith("/api/import/kobo/auto")) {
        return { imported: false, reason: "unchanged", snapshot: null, device: mountedStatus };
      }
      if (url.startsWith("/api/import/kobo") && init?.method === "POST") {
        return { snapshot: autoSnapshot, dashboard: autoDashboard };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [autoSnapshot, populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await screen.findByText("Recent books");
    await selectRadixOption("Device filter", "Travel Kobo");
    await waitFor(() => expect(screen.getByLabelText("Device filter")).toHaveTextContent("Travel Kobo"));

    await userEvent.click(screen.getByRole("link", { name: "Import / Export" }));
    await userEvent.click(screen.getByRole("button", { name: "Import from Kobo" }));

    await waitFor(() => expect(screen.getByText("Imported from Kobo")).toBeInTheDocument());
    expect(screen.getByLabelText("Device filter")).toHaveTextContent("Travel Kobo");
  });

  it("follows the system dark mode preference", async () => {
    stubSystemMedia({ dark: true });
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [] };
      return emptyDashboard;
    });

    render(<App />);

    await screen.findByText("No database yet");
    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
  });

  it("defaults to automatic light mode independently of a generic saved theme", async () => {
    localStorage.setItem("theme", "dark");
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return { mounted: false, database_found: false, candidates: [] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [] };
      return emptyDashboard;
    });
    render(<App />);
    await userEvent.click(screen.getByRole("link", { name: /Settings/i }));

    expect(screen.getByRole("combobox", { name: "Appearance" })).toHaveTextContent("Auto");
    await waitFor(() => expect(document.documentElement).toHaveClass("light"));
    expect(screen.getByRole("combobox", { name: "Appearance" })).toHaveTextContent("Auto (Light)");
  });

  it("saves manual themes and resumes live browser preference changes in Auto", async () => {
    const setSystemDark = stubSystemMedia({ dark: true });
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return { mounted: false, database_found: false, candidates: [] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [] };
      return emptyDashboard;
    });
    const app = render(<App />);
    await userEvent.click(screen.getByRole("link", { name: /Settings/i }));
    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));

    await selectRadixOption("Appearance", "Light");
    await waitFor(() => expect(document.documentElement).toHaveClass("light"));
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(localStorage.getItem("kostats-theme")).toBe("light");
    app.unmount();
    render(<App />);
    expect(screen.getByRole("combobox", { name: "Appearance" })).toHaveTextContent("Light");
    await waitFor(() => expect(document.documentElement).toHaveClass("light"));

    setSystemDark(false);
    await selectRadixOption("Appearance", "Dark");
    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    expect(localStorage.getItem("kostats-theme")).toBe("dark");
    setSystemDark(true);
    setSystemDark(false);
    expect(document.documentElement).toHaveClass("dark");

    await selectRadixOption("Appearance", "Auto (Light)");
    await waitFor(() => expect(document.documentElement).toHaveClass("light"));
    expect(localStorage.getItem("kostats-theme")).toBe("system");
    setSystemDark(true);
    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    expect(screen.getByRole("combobox", { name: "Appearance" })).toHaveTextContent("Auto (Dark)");
    setSystemDark(false);
    await waitFor(() => expect(document.documentElement).toHaveClass("light"));
  });

  it("renders latest snapshot data when Kobo is not mounted", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);

    expect((await screen.findAllByText("1h 30m")).length).toBeGreaterThan(0);
    expect(screen.getByText("Kobo not mounted")).toBeInTheDocument();
    expect(screen.getAllByText("Piranesi").length).toBeGreaterThan(0);
  });

  it("renders shadcn charts for dashboard reading data", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);

    expect(await screen.findByText("Daily reading")).toBeInTheDocument();
    expect(screen.getByText("Monthly reading")).toBeInTheDocument();
    expect(screen.getByText("Top books")).toBeInTheDocument();
    expect(document.querySelectorAll('[data-slot="chart"]')).toHaveLength(2);
    expect(screen.getAllByText("Piranesi").length).toBeGreaterThan(0);
  });

  it("renders the editorial overview hierarchy with compact provenance", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);

    expect(await screen.findByText("Total reading time")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Reading overview", level: 1 })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Overview/i })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("Days read")).toBeInTheDocument();
    expect(screen.getByText("Books in library")).toBeInTheDocument();
    expect(screen.getAllByText("Pages seen").length).toBeGreaterThan(0);
    expect(screen.queryByText("Currently reading")).not.toBeInTheDocument();
    expect(screen.queryByText("Recently read")).not.toBeInTheDocument();
    expect(screen.getByTestId("dashboard-primary-insights")).toHaveClass("min-w-0");
    const metricTrigger = screen.getByRole("combobox", { name: "Reading chart metric" });
    expect(metricTrigger.closest('[data-slot="card-header"]')).toContainElement(screen.getByText("Daily reading"));
    await selectRadixOption("Reading chart metric", "Pages");
    expect(screen.getByRole("combobox", { name: "Reading chart metric" })).toHaveTextContent("Pages");
    expect(screen.getByRole("combobox", { name: "Reading chart metric" })).toBe(metricTrigger);
    await selectRadixOption("Reading chart metric", "Time");
    expect(screen.getByRole("combobox", { name: "Reading chart metric" })).toHaveTextContent("Time");
    expect(screen.queryByText("Recent sessions")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "More reading insights" })).not.toBeInTheDocument();
    expect(screen.queryByText("Longer-term patterns and all-time leaders.")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Device import status").closest('[data-slot="card"]')).toBeNull();
  });

  it("renders compact daily chart bars through Recharts", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      bottom: 0,
      height: 210,
      left: 0,
      right: 327,
      top: 0,
      width: 327,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const daily = Array.from({ length: 20 }, (_, index) => ({
      date: `2026-05-${String(index + 1).padStart(2, "0")}`,
      label: `Day ${index + 1}`,
      minutes: index + 1,
    }));

    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return {
        ...populatedDashboard,
        charts: { ...populatedDashboard.charts, daily },
      };
    });

    render(<App />);

    expect(await screen.findByText("Daily reading")).toBeInTheDocument();
    const chartCard = screen.getByText("Daily reading").closest('[data-slot="card"]');
    expect(chartCard).not.toBeNull();
    expect(Array.from(chartCard!.querySelectorAll<SVGPathElement>("path.recharts-rectangle")))
      .toHaveLength(daily.length);
    for (const bar of chartCard!.querySelectorAll<SVGPathElement>("path.recharts-rectangle")) {
      const width = Number(bar.getAttribute("width"));
      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThanOrEqual(16);
    }
  });

  it("renders sparse monthly chart data through Recharts", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      bottom: 0,
      height: 210,
      left: 0,
      right: 224,
      top: 0,
      width: 224,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const monthly = Array.from({ length: 5 }, (_, index) => ({
      month: `2026-${String(index + 1).padStart(2, "0")}`,
      label: `Month ${index + 1}`,
      hours: index + 1,
    }));

    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return {
        ...populatedDashboard,
        charts: {
          ...populatedDashboard.charts,
          monthly,
        },
      };
    });

    render(<App />);

    expect(await screen.findByText("Monthly reading")).toBeInTheDocument();
    expect(document.querySelectorAll('[data-slot="chart"]').length).toBeGreaterThan(0);
    expect(document.querySelectorAll(".recharts-bar-rectangle").length).toBeGreaterThan(0);
  });

  it("keeps long chart values and endpoint dates inside a narrow SVG", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const width = this.id === "recharts_measurement_span" ? (this.textContent?.length ?? 0) * 7 : 280;
      const height = this.id === "recharts_measurement_span" ? 14 : 210;
      return { bottom: height, height, left: 0, right: width, top: 0, width, x: 0, y: 0, toJSON: () => ({}) };
    });
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return { mounted: false, database_found: false, candidates: [] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return {
        ...populatedDashboard,
        charts: {
          ...populatedDashboard.charts,
          monthly: [
            { month: "2026-01", label: "Jan 26", hours: 1 },
            { month: "2026-10", label: "Oct 26", hours: 1234.5 },
          ],
        },
      };
    });
    render(<App />);
    const card = (await screen.findByText("Monthly reading")).closest('[data-slot="card"]')!;
    await waitFor(() => expect(card.querySelectorAll(".recharts-yAxis-tick-labels text").length).toBeGreaterThan(0));
    const svg = card.querySelector("svg.recharts-surface")!;
    const width = Number(svg.getAttribute("width"));
    for (const tick of card.querySelectorAll(".recharts-yAxis-tick-labels text")) {
      expect(Number(tick.getAttribute("x"))).toBeGreaterThanOrEqual(44);
      expect(Number(tick.getAttribute("y"))).toBeGreaterThanOrEqual(12);
    }
    const dateTicks = Array.from(card.querySelectorAll(".recharts-xAxis-tick-labels text"));
    expect(dateTicks.map((tick) => tick.textContent?.replace(/\s/g, ""))).toEqual(["Jan26", "Oct26"]);
    expect(Number(dateTicks.at(-1)!.getAttribute("x"))).toBeLessThanOrEqual(width - 16);
  });

  it("renders a label for every top book", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      bottom: 0,
      height: 210,
      left: 0,
      right: 327,
      top: 0,
      width: 327,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const topBooks = Array.from({ length: 10 }, (_, index) => ({
      id: String(index + 1),
      title: `Chart Book ${index + 1}: A long title that must remain readable without a tooltip`,
      hours: 10 - index,
    }));

    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return {
        ...populatedDashboard,
        charts: {
          ...populatedDashboard.charts,
          top_books: topBooks,
        },
      };
    });

    render(<App />);

    expect(await screen.findByText("Top books")).toBeInTheDocument();
    const list = within(screen.getByRole("list", { name: "Top books" }));
    expect(list.getAllByRole("listitem")).toHaveLength(10);
    for (const book of topBooks) {
      expect(list.getByText(book.title)).toBeVisible();
    }
    await userEvent.click(list.getByRole("button", { name: /Chart Book 1:/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Piranesi" })).toBeInTheDocument();
    expect(within(dialog).getByText("Reading time")).toBeInTheDocument();
  });

  it("shows calendar heatmap values on hover", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Calendar/i }));

    const readingDay = screen.getByLabelText(
      "Monday, May 4, 2026: 1h 30m read, intensity 4 of 4. View 2 books",
    );
    await userEvent.hover(readingDay);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Monday, May 4, 20261h 30m readView 2 books",
    );
    await userEvent.unhover(readingDay);

    expect(screen.getByLabelText("Sunday, June 7, 2026: no reading")).toBeInTheDocument();
  });

  it("opens Books filtered to the books contributing to a selected calendar day", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Calendar/i }));
    const readingDayButton = screen.getByRole("button", {
      name: "Monday, May 4, 2026: 1h 30m read, intensity 4 of 4. View 2 books",
    });
    expect(readingDayButton.closest('[role="gridcell"]')).toBeInTheDocument();
    await userEvent.click(readingDayButton);

    expect(screen.getByText(/Reading on Monday, May 4, 2026/)).toHaveTextContent(
      "Reading on Monday, May 4, 2026 · 2 of 2 books",
    );
    expect(screen.getByText("Piranesi")).toBeInTheDocument();
    expect(screen.getByText("A Wizard of Earthsea")).toBeInTheDocument();
    expect(screen.queryByText("Notes on a Small Planet")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Clear date" }));
    expect(screen.getByText("3 of 3 books")).toBeInTheDocument();
    expect(screen.getByText("Notes on a Small Planet")).toBeInTheDocument();
  });

  it("shows manual fallback when Kobo import fails", async () => {
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    mockFetch((url, init) => {
      if (url.startsWith("/api/import/kobo/auto")) {
        return {
          imported: false,
          reason: "unchanged",
          snapshot: null,
          device: mountedStatus,
        };
      }
      if (url.startsWith("/api/import/kobo") && init?.method === "POST") {
        return new Error("Kobo is mounted, but the app could not read the KOReader database.");
      }
      if (url.startsWith("/api/device/status")) {
        return mountedStatus;
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [] };
      return emptyDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: /Import from Kobo/i }));

    await waitFor(() => {
      expect(screen.getByText("Import failed")).toBeInTheDocument();
    });
    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent("Kobo could not be imported");
    expect(within(warning).getByText(/could not read the KOReader database/)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-sonner-toast]")).toHaveLength(0);
    expect(screen.getAllByRole("button", { name: /Upload DB/i }).length).toBeGreaterThan(0);
  });

  it("checks once per tab at startup and keeps subsequent polling read-only", async () => {
    let statusReads = 0;
    const importRequests: string[] = [];
    mockFetch((url) => {
      if (url.startsWith("/api/import/")) importRequests.push(url);
      if (url.startsWith("/api/device/status")) {
        statusReads += 1;
        return { mounted: false, database_found: false, candidates: [],
          background_import: { matches_device: false, revision: 0, error: null } };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [] };
      return emptyDashboard;
    });
    render(<App />);
    render(<App />);
    await waitFor(() => expect(statusReads).toBe(4));
    await act(async () => { vi.advanceTimersByTime(15000); });
    await waitFor(() => expect(statusReads).toBe(6));
    expect(importRequests).toEqual(["/api/import/kobo/auto", "/api/import/kobo/auto"]);
  });

  it("shows saved data while the startup check is slow, then displays its result", async () => {
    let completeCheck!: (value: unknown) => void;
    const pendingCheck = new Promise((resolve) => { completeCheck = resolve; });
    let imported = false;
    mockFetch((url) => {
      if (url.startsWith("/api/import/kobo/auto")) return pendingCheck;
      if (url.startsWith("/api/device/status")) return {
        mounted: true, database_found: true, permission_error: null, candidates: [],
        background_import: { matches_device: imported, revision: imported ? 1 : 0, error: null },
      };
      if (url.startsWith("/api/snapshots")) return { snapshots: [imported ? autoSnapshot : populatedDashboard.snapshot] };
      return imported ? autoDashboard : populatedDashboard;
    });
    render(<App />);
    expect((await screen.findAllByText("Piranesi")).length).toBeGreaterThan(0);
    const banner = within(screen.getByLabelText("Device import status"));
    expect(banner.getByText(/May 31, 2026/)).toBeInTheDocument();
    imported = true;
    await act(async () => { completeCheck({ imported: true }); });
    expect(await banner.findByText(/Jun 1, 2026/)).toBeInTheDocument();
  });

  it("renders Windows Kobo paths with one immediate import check", async () => {
    const mountedStatus = {
      mount_path: "E:\\",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "E:\\.adds\\koreader\\settings\\statistics.sqlite3",
      permission_error: null,
      candidates: [],
      searched_mount_paths: ["C:\\", "E:\\"],
    };
    const autoImportUrls: string[] = [];
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return mountedStatus;
      if (url.startsWith("/api/import/kobo/auto")) {
        autoImportUrls.push(url);
        return {
          imported: true,
          reason: "changed",
          snapshot: windowsAutoSnapshot,
          device: mountedStatus,
          dashboard: { ...autoDashboard, snapshot: windowsAutoSnapshot },
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [windowsAutoSnapshot] };
      return { ...autoDashboard, snapshot: windowsAutoSnapshot };
    });

    render(<App />);

    const deviceBanner = within(screen.getByLabelText("Device import status"));
    expect(await deviceBanner.findByText("Device matches latest snapshot")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: /Snapshots/i }));
    expect(screen.getAllByText(/E:\\.adds\\koreader\\settings\\statistics.sqlite3/).length).toBeGreaterThan(0);
    expect(autoImportUrls).toEqual(["/api/import/kobo/auto"]);
  });

  it("checks once on startup then reads backend import status", async () => {
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    const autoImportUrls: string[] = [];
    const dashboardUrls: string[] = [];
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return mountedStatus;
      if (url.startsWith("/api/import/kobo/auto")) {
        autoImportUrls.push(url);
        return {
          imported: true,
          reason: "changed",
          snapshot: autoSnapshot,
          device: mountedStatus,
          dashboard: autoDashboard,
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [autoSnapshot] };
      if (url.startsWith("/api/dashboard")) dashboardUrls.push(url);
      return autoDashboard;
    });

    render(<App />);

    const deviceBanner = within(screen.getByLabelText("Device import status"));
    expect(await deviceBanner.findByText("Device matches latest snapshot")).toBeInTheDocument();
    expect(deviceBanner.getByText(/Jun 1, 2026/)).toBeInTheDocument();
    expect(autoImportUrls).toEqual(["/api/import/kobo/auto"]);
    expect(dashboardUrls).toHaveLength(1);

    await act(async () => {
      vi.advanceTimersByTime(15000);
    });
    expect(autoImportUrls).toEqual(["/api/import/kobo/auto"]);
    expect(dashboardUrls).toHaveLength(1);
  });

  it("refreshes when the backend imports a newly connected Kobo", async () => {
    const disconnectedStatus = {
      mount_path: null,
      mounted: false,
      database_found: false,
      selected_path: null,
      permission_error: null,
      candidates: [],
    };
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    let connected = false;
    const autoImportUrls: string[] = [];
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return connected ? mountedStatus : disconnectedStatus;
      if (url.startsWith("/api/import/kobo/auto")) {
        autoImportUrls.push(url);
        return {
          imported: true,
          reason: "changed",
          snapshot: autoSnapshot,
          device: mountedStatus,
          dashboard: autoDashboard,
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: connected ? [autoSnapshot] : [] };
      return connected ? autoDashboard : emptyDashboard;
    });

    render(<App />);
    await screen.findByText("No database yet");
    connected = true;

    await act(async () => {
      vi.advanceTimersByTime(15000);
    });

    expect(autoImportUrls).toEqual(["/api/import/kobo/auto"]);
    expect(await screen.findByText("Recent books")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(15000);
    });
    expect(autoImportUrls).toEqual(["/api/import/kobo/auto"]);
  });

  it("continues showing local snapshot data when startup auto-import fails", async () => {
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: false, revision: 0, error: "Unsupported KOReader statistics schema: missing book table" },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    const autoImportUrls: string[] = [];
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return mountedStatus;
      if (url.startsWith("/api/import/kobo/auto")) {
        autoImportUrls.push(url);
        return new Error("Unsupported KOReader statistics schema: missing book table");
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);

    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent("Kobo update failed");
    expect(warning).toHaveTextContent(/Kobo could not be updated/);
    expect(warning).toHaveTextContent(/is still being shown/);
    expect(within(warning).getByText(/Unsupported KOReader statistics schema/)).toBeInTheDocument();
    expect(within(warning).getByRole("button", { name: "Retry Kobo import" })).toBeInTheDocument();
    expect(warning).toHaveClass("bg-warning/10");
    expect(screen.getAllByText("Piranesi").length).toBeGreaterThan(0);
    const snapshotsLink = screen.getByRole("link", { name: /Snapshots/i });
    expect(within(snapshotsLink.closest('[data-sidebar="menu-item"]') as HTMLElement).getByText("1")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(15000);
    });
    expect(autoImportUrls).toEqual(["/api/import/kobo/auto"]);
  });

  it.each([
    ["/api/device/status", "Kobo status unavailable", 0],
    ["/api/dashboard", "Showing existing data", 1],
  ])("clears a 502 from %s when polling recovers", async (endpoint, title, expectedRecoveryReads) => {
    const status = {
      mounted: false, database_found: false, candidates: [],
      background_import: { revision: 0, matches_device: false, error: null },
    };
    let failRequest = false;
    let dashboardRequests = 0;
    mockFetch((url) => {
      if (url.startsWith("/api/dashboard")) dashboardRequests += 1;
      if (failRequest && url.startsWith(endpoint)) return new Response("Bad Gateway", { status: 502 });
      if (url.startsWith("/api/device/status")) return status;
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await screen.findByText("Recent books");
    if (endpoint === "/api/dashboard") {
      // Changing filters starts a dashboard refresh even at the same import revision.
      failRequest = true;
      await selectRadixOption("Device filter", "Travel Kobo");
    } else {
      failRequest = true;
      await act(async () => { vi.advanceTimersByTime(15000); });
    }
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText("Request failed: 502")).toBeInTheDocument();

    const readsBeforeRecovery = dashboardRequests;
    failRequest = false;
    await act(async () => { vi.advanceTimersByTime(15000); });
    await waitFor(() => expect(screen.queryByText(title)).not.toBeInTheDocument());
    expect(screen.queryByText("Request failed: 502")).not.toBeInTheDocument();
    expect(dashboardRequests - readsBeforeRecovery).toBe(expectedRecoveryReads);
  });

  it("clears a polling import failure after an unchanged retry without reloading data", async () => {
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    let failImport = false;
    let dashboardRequests = 0;
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return {
        ...mountedStatus,
        background_import: { selected_path: null, matches_device: !failImport, revision: 0, error: failImport ? "Device read failed" : null },
      };
      if (url.startsWith("/api/import/kobo/auto")) {
        if (failImport) return new Error("Device read failed");
        return { imported: false, reason: "unchanged", snapshot: autoSnapshot, device: mountedStatus };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [autoSnapshot] };
      if (url.startsWith("/api/dashboard")) dashboardRequests += 1;
      return autoDashboard;
    });
    render(<App />);
    expect(await screen.findByText("Device matches latest snapshot")).toBeInTheDocument();
    failImport = true;
    await act(async () => { vi.advanceTimersByTime(15000); });
    expect(await screen.findByText("Kobo update failed")).toBeInTheDocument();
    expect(screen.queryByText("Device matches latest snapshot")).not.toBeInTheDocument();
    expect(screen.queryByText("Dashboard refresh failed")).not.toBeInTheDocument();
    failImport = false;
    await act(async () => { vi.advanceTimersByTime(15000); });
    expect(await screen.findByText("Device matches latest snapshot")).toBeInTheDocument();
    expect(screen.queryByText("Kobo update failed")).not.toBeInTheDocument();
    expect(dashboardRequests).toBe(1);
  });

  it("makes sidebar sections navigable", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [
            {
              path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
              exists: false,
              readable: false,
              error: null,
            },
          ],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);

    expect(screen.queryByRole("button", { name: /Statistics/i })).not.toBeInTheDocument();

    await userEvent.click(await screen.findByRole("link", { name: /Snapshots/i }));
    expect(screen.getAllByText("Snapshots").length).toBeGreaterThan(1);
    expect(screen.getAllByText("20260531T120000Z").length).toBeGreaterThan(0);
    expect(screen.getByRole("region", { name: "Snapshots table" })).toHaveAttribute("tabindex", "0");

    await userEvent.click(screen.getByRole("link", { name: /Calendar/i }));
    expect(screen.getAllByText("Calendar").length).toBeGreaterThan(1);
    expect(screen.getAllByRole("gridcell")).toHaveLength(365);
    expect(screen.getByLabelText(/Sunday, June 8, 2025: no reading/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Monday, April 20, 2026: 15m read, intensity 1 of 4/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Monday, May 4, 2026: 1h 30m read, intensity 4 of 4/)).toBeInTheDocument();
    const calendarSummary = within(screen.getByLabelText("Calendar summary"));
    expect(calendarSummary.getByText("15 days")).toBeInTheDocument();
    expect(calendarSummary.getByText("1h 30m peak")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Monday, January 1, 2024/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: /Settings/i }));
    const appearance = within(screen.getByRole("region", { name: "Appearance" }));
    expect(appearance.getByRole("combobox", { name: "Appearance" })).toHaveTextContent("Auto");
    await userEvent.click(screen.getByRole("link", { name: "Import / Export" }));
    const imports = within(screen.getByRole("region", { name: "Kobo import" }));
    expect(imports.getByText("Kobo mount path")).toBeInTheDocument();
    expect(imports.getByRole("button", { name: "Refresh now" })).toBeInTheDocument();
    expect(imports.getByRole("combobox", { name: "Import device" })).toHaveTextContent("Auto-detected");
    expect(imports.queryByRole("textbox", { name: "New device name" })).not.toBeInTheDocument();
    await selectRadixOption("Import device", "New device");
    expect(imports.getByRole("textbox", { name: "New device name" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: /Settings/i }));
    const devices = within(screen.getByRole("region", { name: "Devices" }));
    expect(devices.getByText(/local snapshots/)).toBeInTheDocument();
    expect(devices.getByRole("textbox", { name: "Label for Primary Kobo" })).toBeInTheDocument();
  });

  it("closes the mobile sidebar after selecting a section", async () => {
    stubSystemMedia({ width: 390 });
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);

    await screen.findByText("Recent books");
    const trigger = document.querySelector('[data-sidebar="trigger"]');
    expect(trigger).not.toBeNull();
    await userEvent.click(trigger as HTMLElement);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    await userEvent.click(await screen.findByRole("link", { name: /Books/i }));

    expect(screen.getByRole("region", { name: "Books table" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.click(trigger as HTMLElement);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: /kostats/i }));

    expect(screen.getByText("Recent books")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("collapses the desktop sidebar to its icon layout", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);

    await screen.findByText("Recent books");
    const dashboardItem = screen.getByRole("link", { name: /Overview/i });
    const booksItem = screen.getByRole("link", { name: /^Books$/i });
    expect(dashboardItem).toHaveAttribute("data-active", "true");
    expect(dashboardItem).toHaveAttribute("aria-current", "page");
    expect(booksItem).not.toHaveAttribute("data-active");
    expect(booksItem).not.toHaveAttribute("aria-current");
    expect(dashboardItem).toHaveAttribute("href", "#dashboard");
    expect(booksItem).toHaveAttribute("href", "#books");

    await userEvent.click(booksItem);

    expect(window.location.hash).toBe("#books");
    expect(dashboardItem).not.toHaveAttribute("data-active");
    expect(dashboardItem).not.toHaveAttribute("aria-current");
    expect(booksItem).toHaveAttribute("data-active", "true");
    expect(booksItem).toHaveAttribute("aria-current", "page");

    act(() => {
      window.history.pushState(null, "", "#dashboard");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(dashboardItem).toHaveAttribute("data-active", "true");
    expect(booksItem).not.toHaveAttribute("data-active");

    act(() => {
      window.location.hash = "books";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(dashboardItem).not.toHaveAttribute("data-active");
    expect(booksItem).toHaveAttribute("data-active", "true");

    const sidebar = document.querySelector('[data-slot="sidebar"][data-state]');
    expect(sidebar).toHaveAttribute("data-state", "expanded");

    const trigger = document.querySelector('[data-sidebar="trigger"]');
    expect(trigger).not.toBeNull();
    await userEvent.click(trigger as HTMLElement);

    expect(sidebar).toHaveAttribute("data-state", "collapsed");
    expect(sidebar).toHaveAttribute("data-collapsible", "icon");
  });

  it("filters unread books separately from unknown status", async () => {
    const unread = { ...populatedDashboard.books[0], id: "unread", title: "Unopened book", status: "unread", progress: null, percent_finished: null, time_seconds: 0, last_open: null };
    const unknown = { ...unread, id: "unknown", title: "Missing history", status: null };
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return { mounted: false, candidates: [] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return { ...populatedDashboard, summary: { ...populatedDashboard.summary, unread_books: 1 }, books: [unread, unknown] };
    });
    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Books/i }));
    await selectRadixOption("Status", "Unread");
    expect(screen.getByText("Unopened book")).toBeInTheDocument();
    expect(screen.queryByText("Missing history")).not.toBeInTheDocument();
    await selectRadixOption("Status", "Unknown");
    expect(screen.getByText("Missing history")).toBeInTheDocument();
    expect(screen.queryByText("Unopened book")).not.toBeInTheDocument();
  });

  it("filters unfinished books to reading and unread statuses", async () => {
    const reading = { ...populatedDashboard.books[0], id: "reading", title: "Started book" };
    const unread = { ...reading, id: "unread", title: "Unopened book", status: "unread", progress: null, percent_finished: null };
    const finished = { ...reading, id: "finished", title: "Completed book", status: "complete", progress: 100 };
    const abandoned = { ...reading, id: "abandoned", title: "Set aside book", status: "abandoned" };
    const unknown = { ...unread, id: "unknown", title: "Missing history", status: null };
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return { mounted: false, candidates: [] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return { ...populatedDashboard, books: [reading, unread, finished, abandoned, unknown] };
    });
    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Books/i }));

    await selectRadixOption("Status", "Unfinished");

    expect(screen.getByText("Started book")).toBeInTheDocument();
    expect(screen.getByText("Unopened book")).toBeInTheDocument();
    expect(screen.queryByText("Completed book")).not.toBeInTheDocument();
    expect(screen.queryByText("Set aside book")).not.toBeInTheDocument();
    expect(screen.queryByText("Missing history")).not.toBeInTheDocument();
  });

  it("shows a filterable and sortable full Books view", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);

    await screen.findByRole("table");
    const recentRegion = screen.getByRole("region", { name: "Recent books table" });
    expect(recentRegion).toHaveClass("overflow-x-auto");
    expect(screen.getByRole("region", { name: "Recent books table" })).toHaveAttribute("tabindex", "0");

    await userEvent.click(await screen.findByRole("link", { name: /Books/i }));
    expect(screen.getAllByText("Books").length).toBeGreaterThan(1);
    const booksTableRegion = screen.getByRole("region", { name: "Books table" });
    expect(booksTableRegion.style.maxHeight).not.toBe("");
    expect(booksTableRegion).toHaveClass("overflow-x-auto");
    expect(booksTableRegion).toHaveClass("overflow-y-auto");
    expect(booksTableRegion).toHaveAttribute("tabindex", "0");
    expect(screen.getByText("3 of 3 books")).toBeInTheDocument();
    expect(screen.getByText(/3h 40m/)).toBeInTheDocument();
    expect(screen.getByText("A Wizard of Earthsea")).toBeInTheDocument();
    expect(screen.getByText("80 / 200")).toBeInTheDocument();
    expect(screen.getByText("2 records")).toBeInTheDocument();
    const titleResizer = screen.getByRole("separator", { name: "Resize Title column" });
    const initialTitleWidth = Number(titleResizer.getAttribute("aria-valuenow"));
    expect(titleResizer).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(titleResizer, { key: "ArrowRight" });
    expect(titleResizer).toHaveAttribute("aria-valuenow", String(initialTitleWidth + 16));

    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    const authorColumn = screen.getByRole("menuitemcheckbox", { name: "Author" });
    expect(authorColumn).toHaveAttribute("data-state", "checked");
    await userEvent.click(authorColumn);
    expect(screen.queryByRole("columnheader", { name: /Author/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Ursula K. Le Guin")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    await userEvent.click(screen.getByRole("menuitemcheckbox", { name: "Author" }));
    expect(await screen.findByRole("columnheader", { name: /Author/ })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Search"), "le guin");
    expect(screen.getByText("1 of 3 books")).toBeInTheDocument();
    expect(screen.getByText("A Wizard of Earthsea")).toBeInTheDocument();
    expect(screen.queryByText("Piranesi")).not.toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Search"));
    await selectRadixOption("Status", "Finished");
    expect(screen.getByText("A Wizard of Earthsea")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(screen.queryByText("Piranesi")).not.toBeInTheDocument();

    await selectRadixOption("Status", "Reading");
    expect(screen.getByText("Piranesi")).toBeInTheDocument();
    expect(screen.getByText("Notes on a Small Planet")).toBeInTheDocument();
    expect(screen.queryByText("A Wizard of Earthsea")).not.toBeInTheDocument();

    await selectRadixOption("Status", "Unknown");
    expect(screen.queryByText("Notes on a Small Planet")).not.toBeInTheDocument();
    expect(screen.queryByText("A Wizard of Earthsea")).not.toBeInTheDocument();

    await selectRadixOption("Status", "All books");
    const booksTable = screen.getByRole("table");
    const titleHeader = within(booksTable).getByRole("columnheader", { name: /Title/i });
    const timeHeader = within(booksTable).getByRole("columnheader", { name: /Time/i });
    const pagesHeader = within(booksTable).getByRole("columnheader", { name: /Pages seen/i });
    const progressHeader = within(booksTable).getByRole("columnheader", { name: /Progress/i });
    const lastOpenedHeader = within(booksTable).getByRole("columnheader", { name: /Last opened/i });
    expect(lastOpenedHeader).toHaveAttribute("aria-sort", "descending");

    await userEvent.click(within(titleHeader).getByRole("button", { name: /Title/i }));
    expect(titleHeader).toHaveAttribute("aria-sort", "ascending");
    let rows = within(booksTable).getAllByRole("row");
    expect(within(rows[1]).getByText("A Wizard of Earthsea")).toBeInTheDocument();

    await userEvent.click(within(titleHeader).getByRole("button", { name: /Title/i }));
    expect(titleHeader).toHaveAttribute("aria-sort", "descending");
    rows = within(booksTable).getAllByRole("row");
    expect(within(rows[1]).getByText("Piranesi")).toBeInTheDocument();

    await userEvent.click(within(timeHeader).getByRole("button", { name: /Time/i }));
    expect(timeHeader).toHaveAttribute("aria-sort", "ascending");
    rows = within(booksTable).getAllByRole("row");
    expect(within(rows[1]).getByText("Notes on a Small Planet")).toBeInTheDocument();

    await userEvent.click(within(timeHeader).getByRole("button", { name: /Time/i }));
    expect(timeHeader).toHaveAttribute("aria-sort", "descending");
    rows = within(booksTable).getAllByRole("row");
    expect(within(rows[1]).getByText("A Wizard of Earthsea")).toBeInTheDocument();

    await userEvent.click(within(pagesHeader).getByRole("button", { name: /Pages seen/i }));
    expect(pagesHeader).toHaveAttribute("aria-sort", "ascending");
    rows = within(booksTable).getAllByRole("row");
    expect(within(rows[1]).getByText("Notes on a Small Planet")).toBeInTheDocument();

    await userEvent.click(within(progressHeader).getByRole("button", { name: /Progress/i }));
    expect(progressHeader).toHaveAttribute("aria-sort", "ascending");
    rows = within(booksTable).getAllByRole("row");
    expect(within(rows[1]).getByText("Notes on a Small Planet")).toBeInTheDocument();

    await userEvent.click(within(lastOpenedHeader).getByRole("button", { name: /Last opened/i }));
    expect(lastOpenedHeader).toHaveAttribute("aria-sort", "ascending");
    rows = within(booksTable).getAllByRole("row");
    expect(within(rows[1]).getByText("Notes on a Small Planet")).toBeInTheDocument();
  });

  it("sizes book table viewports to the page and dashboard card, with fixed headers and pinned details", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return { mounted: false, database_found: false, candidates: [] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });
    let pageHeight = 700;
    let dashboardCardTop = 2000;
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("page-content") ? pageHeight : 0;
    });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const label = this.getAttribute("aria-label");
      const top = label === "Page content" ? 60
        : label === "Recent books table" ? dashboardCardTop + 60
          : label === "Books table" ? 240
            : this.querySelector('[aria-label="Recent books table"]') ? dashboardCardTop : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) };
    });
    const observers = new Set<() => void>();
    vi.stubGlobal("ResizeObserver", class {
      constructor(private callback: () => void) {}
      observe(target: HTMLElement) {
        if (target.classList.contains("page-content")) observers.add(this.callback);
      }
      unobserve() {}
      disconnect() { observers.delete(this.callback); }
    });
    render(<App />);
    await screen.findByRole("table");
    const recent = screen.getByRole("region", { name: "Recent books table" });
    expect(recent).toHaveStyle({ maxHeight: "640px" });
    const pageContent = screen.getByRole("region", { name: "Page content" }).firstElementChild as HTMLElement;
    const recentCard = recent.closest('[data-slot="card"]') as HTMLElement;
    pageContent.style.padding = "20px";
    recentCard.style.paddingBottom = "16px";
    act(() => observers.forEach((callback) => callback()));
    expect(recent).toHaveStyle({ maxHeight: "584px" });
    pageContent.style.padding = "";
    recentCard.style.paddingBottom = "";
    act(() => observers.forEach((callback) => callback()));
    expect(recent).toHaveClass("overflow-y-auto");
    expect(within(recent).getAllByRole("columnheader")[0]).toHaveClass("sticky", "top-0");
    expect(screen.queryByLabelText("Recent books table horizontal scroll")).not.toBeInTheDocument();
    dashboardCardTop = 100;
    act(() => observers.forEach((callback) => callback()));
    expect(recent).toHaveStyle({ maxHeight: "640px" });
    pageHeight = 500;
    act(() => observers.forEach((callback) => callback()));
    expect(recent).toHaveStyle({ maxHeight: "440px" });
    const details = within(recent).getAllByRole("button", { name: "Details" })[0];
    expect(details.closest("td")).toHaveClass("sticky", "right-0");
    await userEvent.click(details);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("link", { name: /Books/i }));
    const books = screen.getByRole("region", { name: "Books table" });
    expect(books).toHaveStyle({ maxHeight: "320px" });
    expect(books).toHaveClass("overflow-y-auto");
    pageHeight = 700;
    act(() => window.dispatchEvent(new Event("resize")));
    expect(books).toHaveStyle({ maxHeight: "520px" });
    expect(within(books).getAllByRole("columnheader")[0]).toHaveClass("sticky", "top-0");
    expect(within(books).getAllByRole("button", { name: "Details" })[0].closest("td"))
      .toHaveClass("sticky", "right-0");
  });

  it("preserves Books pagination across background refreshes and resets after filtering", async () => {
    const books = Array.from({ length: 21 }, (_, index) => ({
      ...populatedDashboard.books[0],
      id: `book-${index + 1}`,
      title: `Book ${String(index + 1).padStart(3, "0")}`,
      last_open: new Date(Date.UTC(2026, 4, 31 - index)).toISOString(),
      source_book_ids: [`book-${index + 1}`],
      source_md5s: [`book-${index + 1}-md5`],
      cover_url: null,
      merged_count: 1,
    }));
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    let revision = 0;
    let dashboardRequests = 0;
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return { ...mountedStatus, background_import: { ...mountedStatus.background_import, revision } };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      if (url.startsWith("/api/dashboard")) {
        dashboardRequests += 1;
        return { ...populatedDashboard, books: dashboardRequests >= 3 ? books.slice(0, 20) : books };
      }
      return { ...populatedDashboard, books };
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Books/i }));

    const tableRegion = screen.getByRole("region", { name: "Books table" });
    expect(within(tableRegion).getAllByRole("row")).toHaveLength(21);
    expect(screen.getByText("1–20 of 21")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(tableRegion.nextElementSibling).toContainElement(screen.getByText("Page 1 of 2"));
    expect(screen.queryByText("Book 021")).not.toBeInTheDocument();

    tableRegion.scrollTop = 300;
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Book 021")).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(tableRegion.closest('[data-slot="card"]')?.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(tableRegion.scrollTop).toBe(0);

    revision += 1;
    await act(async () => {
      vi.advanceTimersByTime(15000);
    });
    await waitFor(() => expect(dashboardRequests).toBe(2));
    expect(screen.getByText("Book 021")).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();

    revision += 1;
    await act(async () => {
      vi.advanceTimersByTime(15000);
    });
    await waitFor(() => expect(dashboardRequests).toBe(3));
    expect(screen.getByText("Book 001")).toBeInTheDocument();
    expect(screen.queryByText("Book 021")).not.toBeInTheDocument();
    expect(screen.queryByText(/Page \d of \d/)).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Search"), "Book 001");
    expect(screen.getByText("Book 001")).toBeInTheDocument();
    expect(screen.queryByText(/Page \d of \d/)).not.toBeInTheDocument();
  });

  it("keeps sparse page panels from stretching to fill the viewport", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Calendar/i }));

    expect(screen.getAllByText("Calendar").length).toBeGreaterThan(1);
  });

  it("renders a trailing-year grid when there are no reading days", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [] };
      return emptyDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Calendar/i }));

    const heatmap = screen.getByLabelText("Scrollable reading calendar heatmap");
    expect(within(heatmap).getAllByRole("gridcell")).toHaveLength(365);
    expect(screen.getByLabelText(/Sunday, June 8, 2025: no reading/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Sunday, June 7, 2026: no reading/)).toBeInTheDocument();
    expect(within(screen.getByLabelText("Calendar summary")).getByText("0 days")).toBeInTheDocument();
    expect(screen.queryByText("No reading days yet")).not.toBeInTheDocument();
  });

  it("opens an overflowing calendar at the current week without a dashboard refresh during status polling", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("calendar-scroll") ? 828 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("calendar-scroll") ? 340 : 0;
    });
    let dashboardRequests = 0;
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      dashboardRequests += 1;
      return {
        ...populatedDashboard,
        charts: {
          ...populatedDashboard.charts,
          calendar: { ...populatedDashboard.charts.calendar },
        },
      };
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Calendar/i }));

    const heatmap = screen.getByLabelText("Scrollable reading calendar heatmap");
    expect(heatmap).toHaveProperty("scrollLeft", 488);
    const initialDashboardRequests = dashboardRequests;

    heatmap.scrollLeft = 120;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });

    expect(dashboardRequests).toBe(initialDashboardRequests);
    expect(heatmap).toHaveProperty("scrollLeft", 120);
  });

  it("keeps latest import metadata separate from the selected snapshot", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot, olderSnapshot] };
      if (url.includes(`snapshot_id=${olderSnapshot.id}`)) return olderDashboard;
      return populatedDashboard;
    });

    render(<App />);

    await userEvent.click(await screen.findByRole("link", { name: /Snapshots/i }));
    await userEvent.click(screen.getAllByRole("button", { name: "View" })[0]);

    expect((await screen.findAllByText("Older Book")).length).toBeGreaterThan(0);
    const deviceBanner = within(screen.getByLabelText("Device import status"));
    expect(deviceBanner.getByText(/May 1, 2026/)).toBeInTheDocument();
    expect(deviceBanner.queryByText("Viewing")).not.toBeInTheDocument();
    expect(deviceBanner.queryByText("Latest")).not.toBeInTheDocument();
    expect(deviceBanner.queryByText(/May 31, 2026/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Device filter")).toHaveTextContent("Travel Kobo");
  });

  it("preserves a selected snapshot after the backend imports a newer database", async () => {
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    let autoImportChanged = false;
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return mountedStatus;
      if (url.startsWith("/api/import/kobo/auto")) {
        return autoImportChanged
          ? {
              imported: true,
              reason: "changed",
              snapshot: autoSnapshot,
              device: mountedStatus,
              dashboard: autoDashboard,
            }
          : {
              imported: false,
              reason: "unchanged",
              snapshot: populatedDashboard.snapshot,
              device: mountedStatus,
            };
      }
      if (url.startsWith("/api/snapshots")) {
        return {
          snapshots: autoImportChanged
            ? [autoSnapshot, populatedDashboard.snapshot, olderSnapshot]
            : [populatedDashboard.snapshot, olderSnapshot],
        };
      }
      if (url.includes(`snapshot_id=${olderSnapshot.id}`)) return olderDashboard;
      return populatedDashboard;
    });

    render(<App />);

    expect(await screen.findByText("Device matches latest snapshot")).toBeInTheDocument();

    await userEvent.click(await screen.findByRole("link", { name: /Snapshots/i }));
    await userEvent.click(screen.getAllByRole("button", { name: "View" })[0]);
    expect((await screen.findAllByText("Older Book")).length).toBeGreaterThan(0);

    autoImportChanged = true;
    await userEvent.click(screen.getByRole("link", { name: "Import / Export" }));
    await userEvent.click(screen.getByRole("button", { name: /Refresh now/i }));

    await userEvent.click(screen.getByRole("link", { name: /Overview/i }));
    expect((await screen.findAllByText("Older Book")).length).toBeGreaterThan(0);
    const deviceBanner = within(screen.getByLabelText("Device import status"));
    expect(deviceBanner.getByText(/May 1, 2026/)).toBeInTheDocument();
    expect(deviceBanner.queryByText("Viewing")).not.toBeInTheDocument();
    expect(deviceBanner.queryByText("Latest")).not.toBeInTheDocument();
    expect(deviceBanner.queryByText(/Jun 1, 2026/)).not.toBeInTheDocument();
  });

  it("refreshes merged dashboard data immediately after saving a device label", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      bottom: 0,
      height: 210,
      left: 0,
      right: 327,
      top: 0,
      width: 327,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const initialDashboard = {
      ...populatedDashboard,
      charts: {
        ...populatedDashboard.charts,
        devices: [
          { id: "primary-kobo", label: "Primary Kobo" },
          { id: "travel-kobo", label: "Travel Kobo" },
        ],
        daily_by_device: [
          {
            date: "2026-05-30",
            label: "May 30",
            "primary-kobo": 90,
            "travel-kobo": 30,
          },
        ],
        monthly_by_device: [
          {
            month: "2026-05",
            label: "May 26",
            "primary-kobo": 1.5,
            "travel-kobo": 0.5,
          },
        ],
      },
    };
    const mergedDashboard = {
      ...populatedDashboard,
      summary: {
        ...populatedDashboard.summary,
        total_time_seconds: 7200,
        total_time_label: "2h 00m",
      },
      charts: {
        ...populatedDashboard.charts,
        devices: [{ id: "primary-kobo", label: "Primary Kobo" }],
        daily_by_device: [
          {
            date: "2026-05-30",
            label: "May 30",
            "primary-kobo": 120,
          },
        ],
        monthly_by_device: [
          {
            month: "2026-05",
            label: "May 26",
            "primary-kobo": 2,
          },
        ],
      },
    };
    const dashboardRequests: string[] = [];
    let labelSaved = false;

    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/api/device/status")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            mount_path: "/Volumes/KOBOeReader",
            mounted: false,
            database_found: false,
            selected_path: null,
            permission_error: null,
            candidates: [],
          }),
        });
      }
      if (url.startsWith("/api/devices/travel-kobo") && init?.method === "PATCH") {
        labelSaved = true;
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ device: { ...travelDeviceSummary, label: "Primary Kobo" } }),
        });
      }
      if (url.startsWith("/api/devices")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            devices: labelSaved
              ? [{ ...deviceSummary, snapshot_count: 2 }]
              : [deviceSummary, travelDeviceSummary],
          }),
        });
      }
      if (url.startsWith("/api/snapshots")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ snapshots: [populatedDashboard.snapshot, olderSnapshot] }),
        });
      }
      if (url.startsWith("/api/backups?")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ backups: [] }),
        });
      }
      if (url.startsWith("/api/dashboard")) {
        dashboardRequests.push(url);
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(labelSaved ? mergedDashboard : initialDashboard),
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));

    render(<App />);

    expect((await screen.findAllByText("1h 30m")).length).toBeGreaterThan(0);
    const initialDailyChartCard = screen.getByText("Daily reading").closest('[data-slot="card"]');
    expect(initialDailyChartCard).not.toBeNull();
    expect(Array.from(initialDailyChartCard!.querySelectorAll<SVGPathElement>("path.recharts-rectangle")))
      .toHaveLength(initialDashboard.charts.daily_by_device.length * initialDashboard.charts.devices.length);
    for (const bar of initialDailyChartCard!.querySelectorAll<SVGPathElement>("path.recharts-rectangle")) {
      expect(bar).toHaveAttribute("width", "16");
    }
    const metricTrigger = screen.getByRole("combobox", { name: "Reading chart metric" });
    await selectRadixOption("Reading chart metric", "Pages");
    expect(screen.getByRole("combobox", { name: "Reading chart metric" })).toBe(metricTrigger);
    await selectRadixOption("Reading chart metric", "Time");
    expect(screen.getByRole("combobox", { name: "Reading chart metric" })).toBe(metricTrigger);
    await userEvent.click(screen.getByRole("link", { name: /Settings/i }));
    await userEvent.clear(screen.getByLabelText("Label for Travel Kobo"));
    await userEvent.type(screen.getByLabelText("Label for Travel Kobo"), "Primary Kobo");
    const saveButton = screen.getAllByRole("button", { name: "Save label" }).find((button) => !button.hasAttribute("disabled"));
    expect(saveButton).toBeDefined();
    await userEvent.click(saveButton!);

    await waitFor(() => expect(screen.queryByLabelText("Label for Travel Kobo")).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("link", { name: /Overview/i }));
    expect((await screen.findAllByText("2h 00m")).length).toBeGreaterThan(0);
    expect(dashboardRequests).toContain("/api/dashboard?snapshot_id=latest&device_id=all");
  });

  it("refreshes All devices when moving a snapshot changes the aggregate", async () => {
    const snapshot = populatedDashboard.snapshot;
    const moved = { ...snapshot, device_id: travelDeviceSummary.id, device_label: travelDeviceSummary.label };
    const aggregate = {
      ...populatedDashboard,
      snapshot: { ...snapshot, id: "aggregate", device_id: "all", source: "aggregate" },
    };
    let reassigned = false;
    mockFetch((url, init) => {
      if (url.startsWith("/api/device/status")) {
        return { mounted: false, background_import: { revision: 1, matches_device: false, error: null } };
      }
      if (url === `/api/snapshots/${snapshot.id}/device` && init?.method === "PATCH") {
        reassigned = true;
        return { snapshot: moved };
      }
      if (url.startsWith("/api/snapshots")) {
        return { snapshots: [reassigned ? moved : snapshot, { ...moved, id: "another" }] };
      }
      if (url.startsWith("/api/dashboard")) {
        return reassigned ? { ...aggregate, summary: { ...aggregate.summary, total_time_label: "2h 00m" } } : aggregate;
      }
      return {};
    });

    render(<App />);
    await screen.findByText("Recent books");
    await userEvent.click(screen.getByRole("link", { name: /Snapshots/i }));
    await selectRadixOption(`Device for ${snapshot.id}`, "Travel Kobo");
    await waitFor(() => expect(reassigned).toBe(true));
    await userEvent.click(screen.getByRole("link", { name: /Overview/i }));
    expect((await screen.findAllByText("2h 00m")).length).toBeGreaterThan(0);
  });

  it("creates, previews, confirms, and reports a recovery restore", async () => {
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    let restoreBody: Record<string, unknown> | null = null;
    let targetChanged = true;
    mockFetch((url, init) => {
      if (url.startsWith("/api/device/status")) return mountedStatus;
      if (url.startsWith("/api/import/kobo/auto")) {
        return {
          imported: false,
          reason: "unchanged",
          snapshot: populatedDashboard.snapshot,
          device: mountedStatus,
        };
      }
      if (url.startsWith("/api/backups?")) return { backups: [recoveryBackup] };
      if (url === "/api/backups/kobo") return { created: false, backup: recoveryBackup };
      if (url.endsWith("/restore-preview")) {
        return {
          backup: recoveryBackup,
          target_token: targetChanged ? "original-target" : "previewed-target",
          device: mountedStatus,
          current_koreader_version: "v2026.04",
          version_warning: true,
          required_bytes: 4096,
          available_bytes: 1024 * 1024,
          counts: recoveryBackup.counts,
          exact_matches: [{ title: "Matched Book", source_path: "Book.sdr" }],
          missing_matches: [{ title: "Missing Book", source_path: "Missing.sdr" }],
          ambiguous_matches: [],
          book_count: 2,
        };
      }
      if (url.endsWith("/restore") && init?.method === "POST") {
        restoreBody = JSON.parse(String(init.body));
        if (targetChanged) return new Error("Restore target changed. Preview the backup again.");
        return {
          restored: { settings: 4, databases: 2, sidecars: 1 },
          skipped: { sidecars: 1, extensions: 0 },
          failed: [],
          safety_backup_id: "20260611T120000Z",
          restart_required: true,
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Backups/i }));

    const backupCard = screen.getByRole("article", { name: /Recovery backup/i });
    expect(within(backupCard).getByText("Contains credentials")).toBeInTheDocument();
    expect(within(backupCard).getByText(/KOReader v2026\.03/)).toBeInTheDocument();
    const formatChip = within(backupCard).getByText("Format v2");
    expect(formatChip).toHaveAttribute("tabindex", "0");
    expect(within(backupCard).queryByText(/local backup store/)).not.toBeInTheDocument();
    expect(screen.queryByText(/New backups use v2/)).not.toBeInTheDocument();
    await userEvent.hover(formatChip);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/local backup store/);
    await userEvent.unhover(formatChip);
    formatChip.focus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/local backup store/);
    expect(within(backupCard).getByText("sidecar files")).toBeInTheDocument();
    expect(within(backupCard).getByRole("button", { name: "Restore" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Back up now/i }));
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));

    const preview = await screen.findByRole("dialog", { name: "Restore preview" });
    expect(within(preview).getByText(/differs from the installed/)).toBeInTheDocument();
    expect(within(preview).getByText("Missing Book")).toBeInTheDocument();
    expect(within(preview).getByRole("button", { name: "Restore backup" })).toBeDisabled();

    await userEvent.click(
      within(preview).getByRole("checkbox", { name: /Restore optional extensions/i }),
    );
    await userEvent.click(
      within(preview).getByRole("checkbox", { name: /I understand this will modify/i }),
    );
    await userEvent.click(within(preview).getByRole("button", { name: "Restore backup" }));

    expect(await within(preview).findByText(/Restore target changed/)).toBeInTheDocument();
    expect(restoreBody).toMatchObject({ target_token: "original-target" });
    await userEvent.keyboard("{Escape}");
    targetChanged = false;
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    const refreshed = await screen.findByRole("dialog", { name: "Restore preview" });
    expect(screen.queryByText(/Restore target changed/)).not.toBeInTheDocument();
    expect(within(refreshed).getByRole("button", { name: "Restore backup" })).toBeDisabled();
    await userEvent.click(within(refreshed).getByRole("checkbox", { name: /Restore optional extensions/i }));
    await userEvent.click(within(refreshed).getByRole("checkbox", { name: /I understand this will modify/i }));
    await userEvent.click(within(refreshed).getByRole("button", { name: "Restore backup" }));

    expect((await screen.findAllByText("Restore complete")).length).toBeGreaterThan(0);
    expect(screen.getByText(/20260611T120000Z/)).toBeInTheDocument();
    expect(screen.getByText(/Eject the Kobo and restart KOReader/)).toBeInTheDocument();
    expect(restoreBody).toEqual({
      confirmed: true,
      target_token: "previewed-target",
      restore_optional_extensions: true,
    });
  });

  it("disables import without spinning it while creating a backup", async () => {
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    let releaseBackup!: () => void;
    const backupFinished = new Promise<void>((resolve) => {
      releaseBackup = resolve;
    });

    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return mountedStatus;
      if (url.startsWith("/api/import/kobo/auto")) {
        return { imported: false, reason: "unchanged", snapshot: populatedDashboard.snapshot, device: mountedStatus };
      }
      if (url === "/api/backups/kobo") {
        return backupFinished.then(() => ({ created: false, backup: recoveryBackup }));
      }
      if (url.startsWith("/api/backups?")) return { backups: [recoveryBackup] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Backups/i }));

    const backupButton = screen.getByRole("button", { name: "Back up now" });
    await userEvent.click(backupButton);

    expect(backupButton.querySelector(".animate-spin")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Import / Export" }));
    const importButton = screen.getByRole("button", { name: "Import from Kobo" });
    expect(importButton).toBeDisabled();
    expect(importButton.querySelector(".animate-spin")).not.toBeInTheDocument();

    releaseBackup();
    await waitFor(() => expect(screen.getByText("Recovery backup created")).toBeInTheDocument());
  });

  it("supports legacy backup formats", async () => {
    const mountedStatus = {
      mount_path: "/Volumes/KOBOeReader",
      mounted: true,
      background_import: { selected_path: null, matches_device: true, revision: 0, error: null },
      database_found: true,
      selected_path: "/Volumes/KOBOeReader/.adds/koreader/settings/statistics.sqlite3",
      permission_error: null,
      candidates: [],
    };
    const legacyBackup = { ...recoveryBackup, format_version: 1 };
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) return mountedStatus;
      if (url.startsWith("/api/import/kobo/auto")) {
        return { imported: false, reason: "unchanged", snapshot: populatedDashboard.snapshot, device: mountedStatus };
      }
      if (url.startsWith("/api/backups?")) return { backups: [legacyBackup] };
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Backups/i }));

    const backupCard = screen.getByRole("article", { name: /Recovery backup/i });
    const formatChip = within(backupCard).getByText("Format v1");
    expect(within(backupCard).queryByText(/stored inside the backup archive/)).not.toBeInTheDocument();
    await userEvent.hover(formatChip);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/stored inside the backup archive/);
    expect(within(backupCard).getByRole("button", { name: "Restore" })).toBeEnabled();
  });

  it("exports selected dashboard data", async () => {
    const clickSpy = vi.fn();
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const element = createElement(tagName, options);
      if (tagName === "a") {
        element.click = clickSpy;
      }
      return element;
    });
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:kostats"),
      revokeObjectURL: vi.fn(),
    });
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return {
          mount_path: "/Volumes/KOBOeReader",
          mounted: false,
          database_found: false,
          selected_path: null,
          permission_error: null,
          candidates: [],
        };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Export/i }));
    await userEvent.click(screen.getByRole("button", { name: "Dashboard JSON" }));
    await userEvent.click(screen.getByRole("button", { name: "Books CSV" }));

    expect(clickSpy).toHaveBeenCalledTimes(2);
    const csvBlob = vi.mocked(URL.createObjectURL).mock.calls[1][0] as Blob;
    const csv = await readBlobText(csvBlob);
    expect(csv).toContain("Notes,Records,Source book IDs");
    expect(csv).toContain("Earthsea Cycle,1,en,Finished");
    expect(csv).toContain("2,1; 4");
  });

  it("opens a detailed book dialog with related sessions", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return { mount_path: null, mounted: false, database_found: false, selected_path: null, permission_error: null, candidates: [] };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await userEvent.click(await screen.findByRole("link", { name: /Books/i }));
    const tableCover = screen.getByRole("img", { name: "Cover of Piranesi" });
    expect(tableCover).toHaveAttribute("loading", "lazy");
    await userEvent.click(screen.getByRole("button", { name: "Piranesi" }));

    const dialog = await screen.findByRole("dialog", { name: "Piranesi" });
    const dialogCover = within(dialog).getByRole("img", { name: "Cover of Piranesi" });
    expect(dialogCover).toHaveAttribute("loading", "eager");
    expect(within(dialog).getByText("~22h 30m left")).toBeInTheDocument();
    expect(within(dialog).getByText("22.5 min / 1%")).toBeInTheDocument();
    expect(within(dialog).getByText("Recent sessions")).toBeInTheDocument();
    const sessions = within(dialog).getByRole("region", { name: "Book reading sessions" });
    expect(within(sessions).getByRole("columnheader", { name: /Coverage/ })).toBeInTheDocument();
    expect(within(sessions).getByText("4%")).toBeInTheDocument();
    expect(within(sessions).getByRole("columnheader", { name: /Pages covered/ })).toBeInTheDocument();
    expect(within(dialog).getByText("45m")).toBeInTheDocument();
    await selectRadixOption("Book activity metric", "Pages");
    expect(within(dialog).getByRole("combobox", { name: "Book activity metric" })).toHaveTextContent("Pages");

    fireEvent.error(dialogCover);
    expect(within(dialog).getByRole("img", { name: "No cover available for Piranesi" })).toBeInTheDocument();
  });

  it("opens recent-book details from its explicit action", async () => {
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return { mount_path: null, mounted: false, database_found: false, selected_path: null, permission_error: null, candidates: [] };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [populatedDashboard.snapshot] };
      return populatedDashboard;
    });

    render(<App />);
    await screen.findByText("Recent books");
    expect(screen.queryByRole("separator", { name: "Resize column" })).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Details" })[0]);
    expect(await screen.findByRole("dialog", { name: "Piranesi" })).toBeInTheDocument();
  });

  it("does not show session insights on the overview", async () => {
    const aggregateDashboard = {
      ...populatedDashboard,
      snapshot: { ...populatedDashboard.snapshot, id: "aggregate", source: "aggregate", device_id: "all" },
      insights: {
        sessions: {
          available: true,
          total: 2,
          average_active_seconds: 2700,
          longest_active_seconds: 3600,
          recent: [{
            ...populatedDashboard.insights.sessions.recent[0],
            device_id: "primary-kobo",
            device_label: "Primary Kobo",
          }],
        },
      },
    };
    mockFetch((url) => {
      if (url.startsWith("/api/device/status")) {
        return { mount_path: null, mounted: false, database_found: false, selected_path: null, permission_error: null, candidates: [] };
      }
      if (url.startsWith("/api/snapshots")) return { snapshots: [aggregateDashboard.snapshot] };
      return aggregateDashboard;
    });

    render(<App />);
    await screen.findByText("Recent books");
    expect(screen.queryByText("Recent sessions")).not.toBeInTheDocument();
  });
});
