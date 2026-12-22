import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/202612220001_frontend_auth_compatibility.sql", import.meta.url),
  "utf8",
);

test("frontend compatibility migration creates the exact auth and entitlement objects", () => {
  for (const object of [
    "CREATE TABLE IF NOT EXISTS public.profiles",
    "CREATE TABLE IF NOT EXISTS public.user_roles",
    "CREATE TABLE IF NOT EXISTS public.subscriptions",
    "CREATE TYPE public.app_role AS ENUM",
    "FUNCTION private.has_role(_user_id uuid, _role public.app_role)",
    "FUNCTION public.encryptec_handle_new_user()",
  ]) {
    assert.ok(migration.includes(object), `Missing migration object: ${object}`);
  }
});

test("security-definer functions use an empty search_path", () => {
  assert.equal((migration.match(/SECURITY DEFINER\nSET search_path = ''/g) ?? []).length, 2);
  assert.match(migration, /REVOKE ALL ON FUNCTION private\.has_role\(uuid, public\.app_role\) FROM PUBLIC, anon/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION private\.has_role\(uuid, public\.app_role\) TO authenticated, service_role/);
});

test("browser roles cannot write roles or subscription entitlements", () => {
  assert.match(migration, /GRANT SELECT ON public\.user_roles, public\.subscriptions TO authenticated/);
  assert.doesNotMatch(migration, /CREATE POLICY[^;]+FOR (?:INSERT|UPDATE|DELETE)[^;]+ON public\.(?:user_roles|subscriptions)/is);
  assert.match(migration, /GRANT ALL ON public\.profiles, public\.user_roles, public\.subscriptions TO service_role/);
});

test("new and pre-existing auth users receive only the ordinary user role", () => {
  assert.match(migration, /VALUES \(NEW\.id, 'user'::public\.app_role\)/);
  assert.match(migration, /SELECT u\.id,\s*'user'::public\.app_role\s*FROM auth\.users AS u/);
  assert.doesNotMatch(migration, /INSERT INTO public\.user_roles[^;]+['"]admin['"]/is);
});

test("frontend subscriptions remain a server-written projection of canonical billing state", () => {
  assert.match(migration, /customer_subscriptions remains the canonical crypto billing record/);
  assert.match(migration, /CREATE POLICY "Users and admins can view subscriptions"/);
  assert.match(migration, /user_id = \(SELECT auth\.uid\(\)\)/);
});
