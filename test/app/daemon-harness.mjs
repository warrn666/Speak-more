import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { requestControl } from "../../src/control.mjs";
import { resolvePaths } from "../../src/storage/paths.mjs";
import { desktopEnv, driverAddress } from "../helpers/desktop-env.mjs";

const fixtures = resolve(import.meta.dirname, "../fixtures/daemon");
const root = resolve(import.meta.dirname, "../..");

export async function boot(
  t,
  {
    initialSettings,
    initialConfigDir,
    initialDataDir,
    initialConfig = {},
    onHelperConnected,
    paste = "direct",
    recording = true,
    rejectDirect = false,
    selection = "",
    secrets = {},
    refuseDelete = "",
    refuseSave = "",
    variables = { BAILIAN_API_KEY: "bl-good" },
  } = {},
) {
  const home = mkdtempSync(join(tmpdir(), "dictate-"));
  const opened = () => {
    const file = join(home, "opened");
    return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
  };
  const env = {
    FAKE_SELECTION: selection,
    REFUSE_DELETE: refuseDelete,
    REFUSE_SAVE: refuseSave,
    FAKE_SECRETS: JSON.stringify(secrets),
    FAKE_PASTE: paste,
    REJECT_DIRECT: String(rejectDirect),
    FAKE_RECORDING: String(recording),
    ...desktopEnv(home),
    SPEAKMORE_HELPER: join(fixtures, "helper.mjs"),
    ...variables,
  };
  env.DRIVER = driverAddress(env);
  const { configDir, dataDir, controlSocket } = resolvePaths(env);
  if (initialConfigDir) cpSync(initialConfigDir, configDir, { recursive: true });
  for (const [file, value] of Object.entries(initialConfig)) {
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, file), JSON.stringify(value));
  }
  if (initialSettings) {
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "settings.json"), JSON.stringify(initialSettings));
  }
  if (initialDataDir) cpSync(initialDataDir, dataDir, { recursive: true });
  const control = (cmd, params) => requestControl(controlSocket, cmd, params);
  const runCli = (...args) =>
    promisify(execFile)(process.execPath, [join(root, "bin/speakmore.mjs"), ...args], { env });
  function saveKey(value, ...args) {
    const result = promisify(execFile)(process.execPath, [join(root, "bin/speakmore.mjs"), "key", ...args], { env });
    result.child.stdin.end(value);
    return result;
  }
  const cli = async (...args) => (await runCli(...args)).stdout;
  const server = createServer();
  server.listen(env.DRIVER);
  await once(server, "listening");
  const child = spawn(
    process.execPath,
    ["--import", pathToFileURL(join(fixtures, "provider.mjs")).href, join(root, "src/app/main.mjs")],
    {
      env,
    },
  );
  let logs = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      logs += chunk;
    });
  const closed = once(child, "close");
  let driver;
  t.after(async () => {
    child.kill();
    driver?.destroy();
    server.close();
    await closed;
    rmSync(home, { recursive: true, force: true });
  });
  const commands = [];
  let lines;
  async function connected() {
    [driver] = await Promise.race([
      once(server, "connection"),
      closed.then(() => {
        throw new Error(logs);
      }),
    ]);
    lines = createInterface({ input: driver })[Symbol.asyncIterator]();
    await onHelperConnected?.(opened);
    // 连接可以先于 ready 和模型的启动验证到达。
    while (!t.signal.aborted) {
      const status = await control("status");
      if (!status.starting && status.helper === "running") return;
      await sleep(10);
    }
  }
  await connected();
  async function until(cmd, state) {
    for (;;) {
      const { done, value } = await lines.next();
      if (done) throw new Error(logs);
      const command = JSON.parse(value);
      commands.push(command);
      if (command.cmd === cmd && (!state || command.state === state)) return command;
      if (command.state === "error") throw new Error(`${JSON.stringify(command)}\n${logs}`);
    }
  }
  const send = (event) => driver.write(`${JSON.stringify(event)}\n`);
  function tap() {
    send({ event: "binding", action: "dictate", down: true });
    send({ event: "binding", action: "dictate", down: false });
  }
  const requests = () =>
    !existsSync(join(home, "requests.jsonl"))
      ? []
      : readFileSync(join(home, "requests.jsonl"), "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
  async function crash() {
    const reconnected = connected();
    driver.write("crash\n");
    await reconnected;
  }
  async function waitForExit() {
    const result = await closed;
    for await (const line of lines) commands.push(JSON.parse(line));
    return result;
  }
  return {
    opened,
    logs: () => logs,
    saveKey,
    home,
    crash,
    finishRecording: () => driver.write("finish\n"),
    configDir,
    dataDir,
    runCli,
    waitForExit,
    commands,
    send,
    tap,
    until,
    control,
    cli,
    requests,
  };
}
