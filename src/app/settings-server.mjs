import { spawn as nodeSpawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { findLocale } from "../i18n/index.mjs";
import { browserCommand, supportsFollowMode } from "../platform.mjs";
import { findTheme } from "../themes/index.mjs";
import { DEFAULT_BOOK_NAME, dictionaryFile, MAX_IMPORT_BYTES } from "../vocabulary/terms.mjs";
import { createSettingsApi } from "./settings-api.mjs";
import { microphoneProblem } from "./setup-state.mjs";

const token = () => randomBytes(32).toString("base64url");

// 单次响应带齐静态资源，会话只保留在页面中，无需给其他回环端口发 Cookie。
function renderPage({ theme, platform, say }, nonce, session) {
  const locale = say.locale;
  const { relevance, transfer, noEntries } = findLocale(locale).messages.vocabulary;
  const example = dictionaryFile([
    { standard: "SpeakMore", misheard: ["Speak More", "斯皮克莫"] },
    { standard: "KDE", misheard: [] },
  ]);
  const labels = {
    ...relevance,
    defaultBookHint: say("vocabulary.defaultBookHint", { name: DEFAULT_BOOK_NAME }),
    locale,
    transfer: {
      ...transfer,
      example,
      noEntries,
      maxBytes: MAX_IMPORT_BYTES,
      tooLarge: say("vocabulary.fileTooLarge", { max: MAX_IMPORT_BYTES / 1024 / 1024 }),
    },
  };
  const follow = supportsFollowMode(platform);
  const read = (name) => readFileSync(new URL(`../renderer/settings/${name}`, import.meta.url), "utf8");
  const colors = findTheme(theme).window;
  const variables = (palette) =>
    Object.entries(palette)
      .map(([key, value]) => {
        const name = key.replace(/[A-Z0-9]/g, (c) => `-${c.toLowerCase()}`);
        return `--${name}:${value};`;
      })
      .join("");
  const styles = `:root{${variables(colors.light)}} @media(prefers-color-scheme:dark){:root{${variables(colors.dark)}}}
  ${read("controls.css")}
${read("page.css")}
${read("styles.css")}
${read("vocabulary.css")}
${read("scenes.css")}
${read("recent.css")}
${read("correction.css")}
${read("usage.css")}`;
  const logo = readFileSync(new URL("../../assets/icon.svg", import.meta.url), "utf8");
  const script = `const microphoneHint = ${JSON.stringify(say.text(microphoneProblem(platform))).replaceAll("<", "\\u003c")};
const vocabularyLabels = ${JSON.stringify(labels).replaceAll("<", "\\u003c")};
${read("privacy.mjs")}\n${read("page.mjs")}
${follow ? read("follow.mjs") : ""}
${read("styles.mjs")}
${read("vocabulary.mjs")}
${read("dictionary-import.mjs")}
${read("scenes.mjs")}
${read("recent.mjs")}
${read("correction.mjs")}
${read("usage.mjs")}
if (data && ["/pending", "/recent"].includes(location.pathname)) $(location.pathname.slice(1) + "-nav").click();`;
  return read("index.html")
    .replace(/<!-- follow -->([\s\S]*?)<!-- \/follow -->/g, follow ? "$1" : "")
    .replaceAll("{{nonce}}", nonce)
    .replace("{{session}}", session)
    .replaceAll("{{logo}}", () => logo)
    .replace("/* settings-styles */", () => styles)
    .replace("/* settings-page */", () => script);
}

function launchBrowser(url, { log, platform, spawn = nodeSpawn }) {
  const [command, ...args] = browserCommand(url, platform);
  const child = spawn(command, args, { stdio: "ignore", windowsHide: true });
  child.on("exit", (code) => {
    if (code !== 0) log.warn("settings_browser_failed", { code });
  });
  child.unref();
  return once(child, "spawn").then(
    () => true,
    () => {
      throw new Error("无法打开默认浏览器");
    },
  );
}

export async function startSettingsServer(options) {
  const api = createSettingsApi(options);
  // 只保留最近打开的页面，不需要常驻定时器。
  const links = new Map();
  const sessions = new Map();
  function issue(map, key, ttl) {
    if (map.size >= 32) map.delete(map.keys().next().value);
    map.set(key, Date.now() + ttl);
  }

  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const deny = () => res.writeHead(403).end();
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) return deny();
    if (req.method === "GET" && links.get(req.url) > Date.now()) {
      links.delete(req.url);
      const session = token();
      issue(sessions, `Bearer ${session}`, 8 * 3600_000);
      const nonce = token();
      res.setHeader(
        "Content-Security-Policy",
        `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'`,
      );
      try {
        const html = renderPage(options, nonce, session);
        return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
      } catch {
        return res.writeHead(500).end();
      }
    }
    if (!(sessions.get(req.headers.authorization) > Date.now())) return deny();
    if (req.url !== "/api/settings") return res.writeHead(404).end();
    const json = (code, value) =>
      res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    if (req.method === "GET") return json(200, await api.read());
    if (req.method !== "POST") return res.writeHead(405).end();
    if (req.headers["content-type"]?.split(";")[0] !== "application/json") return res.writeHead(415).end();
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        // 词典文件按原始字节传入，base64 每 3 字节占 4 个字符。
        if (body.length > 16384 + 4 * Math.ceil(MAX_IMPORT_BYTES / 3)) return res.writeHead(413).end();
      }
      const input = JSON.parse(body);
      if (
        body.length > 16384 &&
        !(Object.keys(input).length === 1 && ["previewImport", "import"].includes(input?.vocabulary?.action))
      )
        return res.writeHead(413).end();
      const result = await api.save(input);
      return json(result.error ? 400 : 200, result);
    } catch {
      return json(400, { error: "请求无效" });
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = `127.0.0.1:${server.address().port}`;
  const origin = `http://${host}`;
  return {
    open(page = "settings") {
      if (!["settings", "welcome", "pending", "recent"].includes(page)) throw new Error("无效的设置页面");
      const link = `/${page}?token=${token()}`;
      issue(links, link, 60_000);
      return launchBrowser(origin + link, options);
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
