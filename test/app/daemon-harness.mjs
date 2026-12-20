import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { requestControl } from "../../src/control.mjs";

const fixtures = resolve(import.meta.dirname, "../fixtures/daemon");
const root = resolve(import.meta.dirname, "../..");

export async function boot(
  t,
  {
    initialSettings,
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
  writeFileSync(join(home, "xdg-open"), '#!/bin/sh\necho "$1" >> "$HOME/opened"\n', { mode: 0o700 });
  writeFileSync(
    join(home, "systemctl"),
    '#!/bin/sh\necho "$*" >> "$HOME/systemctl.log"\nif [ "$2" = is-enabled ]; then echo disabled; exit 1; fi\nexit 0\n',
    { mode: 0o700 },
  );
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
    PATH: `${home}:${process.env.PATH}`,
    HOME: home,
    XDG_CONFIG_HOME: join(home, "config"),
    XDG_DATA_HOME: join(home, "share"),
    SPEAKMORE_HELPER: join(fixtures, "helper.mjs"),
    DRIVER: join(home, "driver.sock"),
    ...variables,
    LANG: "zh_CN.UTF-8",
  };
  const configDir = join(env.XDG_CONFIG_HOME, "speakmore");
  for (const [file, value] of Object.entries(initialConfig)) {
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, file), JSON.stringify(value));
  }
  if (initialSettings) {
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "settings.json"), JSON.stringify(initialSettings));
  }
  const dataDir = join(env.XDG_DATA_HOME, "speakmore");
  if (initialDataDir) cpSync(initialDataDir, dataDir, { recursive: true });
  const control = (cmd, params) => requestControl(join(dataDir, "run/control.sock"), cmd, params);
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
  const child = spawn(process.execPath, ["--import", join(fixtures, "provider.mjs"), join(root, "src/app/main.mjs")], {
    env,
  });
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
