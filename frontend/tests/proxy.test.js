// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([["8787", "8787"], [undefined, "18746"]])("uses the backend port %s for API requests", async (port, expected) => {
  vi.stubEnv("KOSTATS_BACKEND_PORT", port);
  const { default: config } = await import("../vite.config");
  expect(config.server?.proxy?.["/api"]).toBe(`http://127.0.0.1:${expected}`);
});
