import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { runInNewContext } from "node:vm";

const file = `${process.env.HOME}/workspace.json`;
for await (const line of createInterface({ input: process.stdin })) {
  const state = JSON.parse(readFileSync(file, "utf8"));
  const desktops = [{ id: "one" }, { id: "two" }];
  const stackingOrder = state.windows.map((internalId, index) => ({
    internalId,
    desktops: [desktops[index]],
    minimized: internalId === state.minimized,
  }));
  const workspace = {
    stackingOrder,
    desktops,
    currentDesktop: desktops.find((d) => d.id === state.desktop),
    get activeWindow() {
      return stackingOrder.find((w) => w.internalId === state.active);
    },
    set activeWindow(window) {
      state.changes.push(window.internalId);
      if (window.internalId !== state.denied) state.active = window.internalId;
    },
  };
  let reply;
  runInNewContext(JSON.parse(line), {
    workspace,
    callDBus: (...args) => {
      reply = args;
    },
  });
  state.desktop = workspace.currentDesktop.id;
  state.minimized = stackingOrder.find((w) => w.minimized)?.internalId;
  writeFileSync(file, JSON.stringify(state));
  console.log(JSON.stringify(reply));
}
