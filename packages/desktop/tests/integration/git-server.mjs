/**
 * Shared helper: a git server on this computer, so the app has a real online copy
 * to get from and send to.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";

export const SIGN_IN = { username: "ada", token: "letmein" };

/** A git server for the folders under `root`. `missing`: it says there is nothing there. `refusing`: it can be read, and takes nothing. */
export function startServer(root) {
  const state = { missing: false, refusing: false, port: 0, close: () => {} };
  const expected = `Basic ${Buffer.from(`${SIGN_IN.username}:${SIGN_IN.token}`).toString("base64")}`;
  const sockets = new Set();
  const server = createServer((req, res) => {
    if (state.missing) return void res.writeHead(404).end();
    if (state.refusing && req.url.includes("git-receive-pack")) return void res.writeHead(500).end();
    if (req.headers.authorization !== expected) return void res.writeHead(401, { "WWW-Authenticate": 'Basic realm="books"' }).end();
    const url = new URL(req.url, "http://x");
    const cgi = spawn("git", ["http-backend"], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: "1",
        PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: req.method,
        CONTENT_TYPE: req.headers["content-type"] ?? "",
        REMOTE_USER: SIGN_IN.username,
        ...(req.headers["content-encoding"] ? { HTTP_CONTENT_ENCODING: req.headers["content-encoding"] } : {}),
      },
    });
    req.pipe(cgi.stdin);
    cgi.stdin.on("error", () => {});
    const out = [];
    cgi.stdout.on("data", (d) => out.push(d));
    cgi.on("close", () => {
      const all = Buffer.concat(out);
      const end = all.indexOf("\r\n\r\n");
      const headers = Object.fromEntries(all.subarray(0, end).toString().split("\r\n").map((l) => l.split(/: (.*)/s).slice(0, 2)));
      const status = Number(headers.Status?.slice(0, 3) ?? 200);
      delete headers.Status;
      res.writeHead(status, headers).end(all.subarray(end + 4));
    });
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  state.close = () => { for (const s of sockets) s.destroy(); return new Promise((r) => server.close(r)); };
  state.open = (port) => new Promise((r) => server.listen(port, "127.0.0.1", () => { state.port = server.address().port; r(); }));
  return state;
}
