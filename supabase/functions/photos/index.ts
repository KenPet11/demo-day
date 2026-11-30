// photos: the host uploads one picture. It is stored in the private bucket "faces" under a random name, and its
// owner gets a signed address that stops working after `days` days.
// kind "face" (the default) is a builder's face, for the venture with that `code`; kind "thumb" is the picture of
// their pitch video; kind "person" is the face of a classmate with no venture, named by the `token` of their own link.
// remove: true takes a pitch picture or a classmate's picture down. The caller must send the host key; nothing here
// is reachable without it.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { host, code, token, image_b64, days, kind, remove } = await req.json();
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const check = await admin.rpc("host_ok", { p_host: host ?? "" });
    if (check.error) return json({ ok: false, code: "check", message: check.error.message }, 500);
    if (!check.data) return json({ ok: false, code: "host", message: "Host only." }, 403);
    const thumb = kind === "thumb";
    const person = kind === "person";
    const takeDown = (thumb || person) && remove;
    if (person ? !token : !code) return json({ ok: false, code: "input", message: person ? "token is required." : "code and image_b64 are required." }, 400);
    if (!image_b64 && !takeDown) return json({ ok: false, code: "input", message: "image_b64 is required." }, 400);

    let prefix: string;
    if (person) {
      // never the link's token in a file's name: a short fingerprint of it
      const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(token))));
      prefix = "person-" + Array.from(d.slice(0, 8)).map((b) => b.toString(16).padStart(2, "0")).join("");
    } else {
      const base = String(code).toLowerCase().replace(/[^a-z0-9]/g, "");
      prefix = thumb ? `thumb-${base}` : base;
    }
    const record = (path: string, url: string) =>
      person
        ? admin.rpc("host_person_photo", { p_host: host, p_token: token, p_path: path, p_url: url })
        : admin.rpc(thumb ? "host_thumb" : "host_photo", { p_host: host, p_code: code, p_path: path, p_url: url });

    const bucket = admin.storage.from("faces");
    // remove this owner's earlier picture of this kind, so an old signed address stops working
    const old = await bucket.list("", { search: prefix + "-" });
    const stale = (old.data ?? []).filter((o) => o.name.startsWith(prefix + "-")).map((o) => o.name);
    if (stale.length) await bucket.remove(stale);
    if (takeDown) {
      const gone = await record("", "");
      if (gone.error) return json({ ok: false, code: "record", message: gone.error.message }, 500);
      return json({ ok: true, removed: stale.length });
    }

    const bytes = Uint8Array.from(atob(image_b64), (c) => c.charCodeAt(0));
    const path = `${prefix}-${crypto.randomUUID()}.jpg`;
    const up = await bucket.upload(path, bytes, { contentType: "image/jpeg", upsert: true, cacheControl: "86400" });
    if (up.error) return json({ ok: false, code: "upload", message: up.error.message }, 500);
    const signed = await bucket.createSignedUrl(path, 60 * 60 * 24 * (Number(days) || 10));
    if (signed.error) return json({ ok: false, code: "sign", message: signed.error.message }, 500);
    const rec = await record(path, signed.data.signedUrl);
    if (rec.error) return json({ ok: false, code: "record", message: rec.error.message }, 500);
    // a classmate the database does not know as one: keep nothing of the picture
    if (person && rec.data && rec.data.ok === false) {
      await bucket.remove([path]);
      return json({ ok: false, code: rec.data.code ?? "who", message: rec.data.message ?? "Not a classmate without a venture." }, 400);
    }
    return json({ ok: true, path, removed: stale.length });
  } catch (e) {
    return json({ ok: false, code: "error", message: String(e) }, 500);
  }
});
