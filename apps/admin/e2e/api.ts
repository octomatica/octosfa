// Calls of the specs that set up their data through the API, as the admin and the app do: JSON
// requests with a token, the photo bytes by a presigned link, a JPEG drawn by the browser.
import { request as httpRequest } from "node:http";
import { expect, type Page } from "@playwright/test";
import { API_URL, MINIO_HOST, MINIO_PORT, PASSWORD } from "./env";

export const ADMIN_API = `${API_URL}/api/admin/v1`;
export const MOBILE_API = `${API_URL}/api/mobile/v1`;

export async function call<T>(
  url: string,
  init: RequestInit & { token?: string } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  if (init.body) headers.set("content-type", "application/json");
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${url}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : (undefined as T);
}

/** Status of an admin API `GET` with the token. */
export async function status(path: string, token: string): Promise<number> {
  const res = await fetch(`${ADMIN_API}${path}`, { headers: { authorization: `Bearer ${token}` } });
  await res.body?.cancel();
  return res.status;
}

export const adminLogin = (email: string, password: string) =>
  call<{ access_token: string; user: { memberships: { project_id: string }[] } }>(
    `${ADMIN_API}/auth/login`,
    { method: "POST", body: JSON.stringify({ email, password }) },
  );

/** PUT of a file by a presigned link, to MinIO on the host port with the signed Host header. */
export function putPhoto(link: { url: string; headers: Record<string, string> }, body: Buffer) {
  const url = new URL(link.url);
  expect(url.host).toBe(MINIO_HOST);
  return new Promise<number>((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: MINIO_PORT,
        method: "PUT",
        path: `${url.pathname}${url.search}`,
        headers: { ...link.headers, host: url.host, "content-length": body.length },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

/** A real JPEG, drawn by the browser. */
export async function jpegOf(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 24;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#27a";
      ctx.fillRect(0, 0, 32, 24);
    }
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  return Buffer.from(dataUrl.split(",")[1] ?? "", "base64");
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Signed in once the app leaves the sign-in page: a `goto` before that would find no session.
  await page.waitForURL((url) => url.pathname !== "/login");
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: /^User menu/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
}

/** The side menu of the open project (issue 322); `name` — its label in the interface language. */
export const projectMenu = (page: Page, name = "Project") => page.getByRole("navigation", { name });

/** Opens `section` of the open project from its side menu. */
export async function goToSection(page: Page, section: string) {
  await projectMenu(page).getByRole("link", { name: section, exact: true }).click();
}

/** From a list of projects: opens `project`, then its `section` from the side menu. */
export async function openSection(page: Page, project: string, section: string) {
  await page.getByRole("link", { name: project, exact: true }).click();
  await goToSection(page, section);
}
