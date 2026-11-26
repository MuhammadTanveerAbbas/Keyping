import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("defines owner-only runs access in both database paths", () => {
  const structure = readFileSync("supabase/database/structure.sql", "utf8");
  const security = readFileSync("supabase/database/security.sql", "utf8");
  const upgrade = readFileSync("supabase/database/upgrade.sql", "utf8");
  expect(structure).toContain("CREATE TABLE IF NOT EXISTS public.runs");
  expect(structure).toContain("operation IN ('chat', 'benchmark')");
  expect(structure).toContain("key_previews VARCHAR(4)[]");
  expect(upgrade).toContain("key_previews VARCHAR(4)[]");
  for (const path of [security, upgrade]) {
    expect(path).toContain("public.runs");
    expect(path).toContain("user_id = auth.uid()");
  }
});
