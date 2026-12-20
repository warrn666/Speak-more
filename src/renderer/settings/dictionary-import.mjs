// 专有词典文件只在浏览器和本机主进程之间传递。
const transfer = vocabularyLabels.transfer;
const importDialog = $("import-dialog");
const destination = $("import-target");
const importName = $("import-name");
const importFile = $("import-file");
const importSubmit = $("import-submit");
let pendingImport;

$("import-open").textContent = transfer.open;
importName.placeholder = transfer.name;
importName.setAttribute("aria-label", transfer.name);
for (const node of importDialog.querySelectorAll("[data-copy]")) node.textContent = transfer[node.dataset.copy];

function downloadDictionary(filename, data, csv = false) {
  const blob = new Blob([csv ? data : JSON.stringify(data, null, 2)], {
    type: csv ? "text/csv;charset=utf-8" : "application/json",
  });
  const link = element("a", "");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function bookTransferButtons(book) {
  const buttons = [
    vocabularyButton(
      transfer.export,
      () =>
        perform("vocabulary-error", async () => {
          const data = await request({ vocabulary: { action: "export", id: book.id } });
          downloadDictionary(`${book.name}.json`, data);
        }),
      "book-export",
    ),
  ];
  if (book.canRestore) {
    const restore = vocabularyButton(
      transfer.restore,
      () => updateVocabulary("restore", { id: book.id }),
      "book-restore",
    );
    restore.title = transfer.restoreHint;
    buttons.push(restore);
  }
  return buttons;
}

$("json-template").onclick = () => downloadDictionary("speakmore-template.json", transfer.example);
$("csv-template").onclick = () => {
  const rows = transfer.example.entries.map(({ standard, misheard }) => [standard, ...misheard].join(","));
  downloadDictionary("speakmore-template.csv", `\uFEFF${[transfer.csvHeader, ...rows].join("\r\n")}\r\n`, true);
};
$("ai-copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(`${transfer.instructions}\n${JSON.stringify(transfer.example)}`);
    $("ai-copy").textContent = transfer.copied;
  } catch {
    $("import-error").textContent = transfer.copyError;
  }
};

function resetImport() {
  pendingImport = null;
  $("import-preview").hidden = true;
  $("import-error").textContent = "";
  $("import-backup").hidden = !destination.value;
  importName.hidden = Boolean(destination.value);
  $("import-filename").textContent = importFile.files[0]?.name ?? "JSON · CSV · TXT";
  importSubmit.textContent = transfer.preview;
  importSubmit.disabled = !importFile.files.length;
  importSubmit.title = importSubmit.disabled ? transfer.required : "";
}

export function openImport(items, book) {
  destination.replaceChildren(...items.map(({ id, name }) => new Option(name, id)), new Option(transfer.create, ""));
  if (book) destination.value = book.id;
  importFile.value = "";
  importName.value = "";
  $("ai-copy").textContent = transfer.copy;
  resetImport();
  importDialog.showModal();
}

destination.onchange = importName.oninput = importFile.onchange = resetImport;
$("import-choose").onclick = () => importFile.click();
$("import-cancel").onclick = () => importDialog.close();

function fileContent(file) {
  if (file.size > transfer.maxBytes) throw new Error(transfer.tooLarge);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error(transfer.failed));
    reader.readAsDataURL(file);
  });
}

function showImportPreview(preview) {
  const counts = ["added", "deleted", "changed"].map((key) => {
    const item = element("div", "");
    item.append(element("strong", String(preview[key])), element("small", transfer[key]));
    return item;
  });
  $("import-counts").replaceChildren(...counts);
  const lines = preview.invalid;
  const summary = [`${transfer.duplicates} ${preview.duplicates}`, `${transfer.invalid} ${lines.length}`];
  if (lines.length) summary.push(`${preview.json ? transfer.indices : transfer.lines} ${lines.join(", ")}`);
  $("import-skipped").textContent = summary.join(" · ");
  $("import-preview").hidden = false;
  if (!preview.canImport) {
    $("import-error").textContent = transfer.noEntries;
    importSubmit.disabled = true;
    importSubmit.title = transfer.noEntries;
  } else {
    importSubmit.textContent = destination.value ? transfer.replace : transfer.confirm;
  }
}

importSubmit.onclick = async () => {
  importDialog.inert = true;
  importDialog.oncancel = (event) => event.preventDefault();
  try {
    if (pendingImport) {
      await updateVocabulary("import", pendingImport);
      if (importDialog.open) {
        const error = $("import-error").textContent;
        resetImport();
        $("import-error").textContent = error;
      }
    } else {
      await perform("import-error", async () => {
        const file = importFile.files[0];
        const target = destination.value ? { id: destination.value } : { name: importName.value };
        const input = { ...target, file: await fileContent(file), filename: file.name };
        const preview = await request({ vocabulary: { action: "previewImport", ...input } });
        if (preview.canImport) pendingImport = { ...input, revision: preview.revision };
        showImportPreview(preview);
      });
    }
  } finally {
    importDialog.inert = false;
    importDialog.oncancel = null;
    if (importDialog.open) importSubmit.focus();
    else pendingImport = null;
  }
};
