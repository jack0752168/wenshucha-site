const mappingFields = [
  { label: "记录 ID", sample: "DEMO-A01", names: "记录ID,记录编号,record_id,id" },
  { label: "案号", sample: "（2025）示例民初1号", names: "案号,案件编号,案件号,案号编号,case_no,case_number,case_id" },
  { label: "法院", sample: "广东某人民法院", names: "法院,审理法院,裁判法院,审判法院,法院名称,court,court_name" },
  { label: "案由", sample: "买卖合同纠纷", names: "案由,案件案由,案件事由,纠纷类型,cause,cause_of_action" },
  { label: "裁判日期", sample: "2025-01-07", names: "裁判日期,判决日期,裁定日期,结案日期,document_date,judgment_date,decision_date,date" },
  { label: "文书类型", sample: "民事判决书", names: "文书类型,文书种类,文书名称,document_type" },
  { label: "原文链接", sample: "", names: "原文链接,来源链接,来源URL,文书链接,source_url,document_url,url" },
  { label: "来源状态", sample: "合成样品，无真实来源", names: "来源状态,source_status" },
];

const entryLabels = ["案号", "法院", "文书类型", "裁判日期", "原告／申请人", "被告／被申请人", "裁判结果"];
const sampleDocument = [
  "广东某人民法院",
  "民事判决书",
  "（2025）示例民初1号",
  "原告：某甲公司。",
  "被告：某乙公司。",
  "",
  "判决如下：",
  "一、被告某乙公司支付示例货款。",
  "二、驳回原告其余诉讼请求。",
  "",
  "审判员 某某",
  "二〇二五年一月七日",
  "书记员 某某",
].join("\n");

const mappingPresets = {
  ledger: ["案件编号", "审理法院", "案由", "判决日期", "文书类型", "原文链接"],
  library: ["记录编号", "案由", "文书类型", "裁判日期", "来源链接", "来源状态"],
  api: ["case_number", "court_name", "cause", "judgment_date", "document_type", "source_url"],
};

const entryPresets = {
  judgment: {
    text: sampleDocument,
    preview: "虚构文书 · 广东某人民法院 · 某甲公司与某乙公司的货款纠纷",
  },
  ruling: {
    text: [
      "浙江某人民法院", "民事裁定书", "（2025）示例执异2号",
      "申请人：某丙公司。", "被申请人：某丁公司。",
      "裁定如下：", "驳回申请。", "审判员 某某", "书记员 某某",
    ].join("\n"),
    preview: "虚构文书 · 原文缺少裁判日期，示例会将该字段留空并标为待复核",
  },
};

function splitHeader(text, separator) {
  const values = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        value += '"';
        index++;
      } else if (quoted || !value.trim()) {
        quoted = !quoted;
      } else {
        value += char;
      }
    } else if (!quoted && char === separator) {
      values.push(value.trim());
      value = "";
    } else if (!quoted && (char === "\n" || char === "\r")) {
      break;
    } else {
      value += char;
    }
  }
  if (quoted) throw new Error("表头里的引号没有配对，请检查后重试。");
  return [...values, value.trim()];
}

function templateHeaders(text) {
  const source = text.replace(/^\uFEFF/, "").trim();
  if (!source) throw new Error("请粘贴列名、选择模板，或先用示例表头。");
  let headers;
  if (/^[{\[]/.test(source)) {
    let data;
    try {
      data = JSON.parse(source);
    } catch {
      throw new Error("JSON 无法读取，请检查文件格式或改用 CSV。");
    }
    const row = data.fields ?? data.records?.[0] ?? (Array.isArray(data) ? data[0] : data);
    if (Array.isArray(data) && data.every(item => typeof item === "string")) {
      headers = data;
    } else if (Array.isArray(row) && row.every(item => typeof item === "string")) {
      headers = row;
    } else if (row && typeof row === "object" && !Array.isArray(row)) {
      headers = Object.keys(row);
    } else {
      throw new Error("请提供含列名的 JSON 对象、记录数组或列名数组。");
    }
  } else {
    // Prefer Excel's tab-separated clipboard format, then ordinary CSV.
    headers = splitHeader(source, "\t");
    if (headers.length === 1) headers = splitHeader(source, ",");
    if (headers.length === 1) headers = splitHeader(source, "，");
  }
  headers = headers.map(name => name.trim());
  if (!headers.length || headers.length > 32 || headers.some(name => !name || name.length > 80)) {
    throw new Error("请提供 1 至 32 个列名，每个列名不超过 80 个字符，且不要留空。");
  }
  if (new Set(headers).size !== headers.length) throw new Error("列名有重复，请修改后再试。");
  return headers;
}

function normalizedHeader(name) {
  return name.normalize("NFKC").toLowerCase().replace(/[\s_-]/g, "");
}

function suggestedField(header) {
  const name = normalizedHeader(header);
  return mappingFields.findIndex(field => field.names.split(",").some(alias => normalizedHeader(alias) === name));
}

function dateValue(raw) {
  const digits = "〇一二三四五六七八九";
  const digit = char => /[零○]/.test(char) ? 0 : digits.indexOf(char);
  const value = part => {
    if (!part) return NaN;
    if (/^\d+$/.test(part)) return Number(part);
    if (!part.includes("十")) return Number(Array.from(part, digit).join(""));
    const [tens, units] = part.split("十");
    return (tens ? digit(tens) : 1) * 10 + (units ? digit(units) : 0);
  };
  const parts = raw.replace(/\s/g, "").match(
    /^(?:(\d{4}|\p{Script=Han}{4})年([\d一二三四五六七八九十]+)月([\d一二三四五六七八九十]+)[日号]|(\d{4})[-/.](\d{1,2})[-/.](\d{1,2}))$/u
  );
  if (!parts) return "";
  const [year, month, day] = (parts[1] ? parts.slice(1, 4) : parts.slice(4)).map(value);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || year > 2100 || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return "";
  return date.toISOString().slice(0, 10);
}

function extractFields(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map(line => line.trim());
  const header = lines.slice(0, 36);
  function first(pattern) {
    for (const [index, line] of header.entries()) {
      const match = pattern.exec(line);
      if (match) return { value: match[1].trim(), line: index, excerpt: line };
    }
    return {};
  }
  function parties(pattern) {
    const matches = [];
    for (const [index, line] of header.entries()) {
      if (/^(?:本院|经审理|原告(?:诉称|请求|主张|诉请|认为)|被告(?:辩称|认为|答辩))/.test(line)) break;
      const match = pattern.exec(line);
      if (!match) continue;
      const value = match[2].trim();
      if (!value || (!match[1] && /^(?:的|与|诉|称|请求|主张|认为|提交|提供|未|已)/.test(value))) continue;
      matches.push({ line: index, value, excerpt: line });
    }
    return matches.length ? {
      value: matches.map(item => item.value).join("、"),
      line: matches[0].line,
      lines: matches.map(item => item.line),
      excerpt: matches.map(item => item.excerpt).join("\n"),
    } : {};
  }
  const caseNumber = first(/((?:\(|（)\s*(?:19|20)\d{2}\s*(?:\)|）)[\u3400-\u9fffa-zA-Z0-9\s-]{1,38}?号)/);
  if (caseNumber.value) caseNumber.value = caseNumber.value.replace(/\s/g, "");
  const court = first(/^(?:法院\s*[:：]\s*)?([^\n:：。；]{2,35}人民法院)$/);
  const type = first(/^(?:文书类型\s*[:：]\s*)?((?:民\s*事|刑\s*事|行\s*政|执\s*行|国\s*家\s*赔\s*偿)?\s*(?:判\s*决|裁\s*定|决\s*定|调\s*解)\s*书)$/);
  if (type.value) type.value = type.value.replace(/\s/g, "");
  const plaintiff = parties(/^(?:原告|再审申请人|申请执行人|申请人|上诉人|公诉机关)\s*(?:[（(][^）)]{1,16}[）)]\s*)?([：:]?)\s*([^，,。；;：:]{1,100})(?=$|[，,。；;])/);
  const defendant = parties(/^(?:被告人|被告|被申请人|被执行人|被上诉人|被申诉人)\s*(?:[（(][^）)]{1,16}[）)]\s*)?([：:]?)\s*([^，,。；;：:]{1,100})(?=$|[，,。；;])/);

  const resultStart = [];
  const dateMatches = [];
  const matchResult = /^(?:判决|裁定|决定|裁判)如下\s*[:：]?\s*(.*)$/;
  const signature = lines.findIndex((line, index) => index >= lines.length - 28 && /^(?:审\s*判\s*[长员]|人民陪审员)/.test(line));
  lines.forEach((line, index) => {
    const start = matchResult.exec(line);
    if (start) resultStart.push({ index, value: start[1] });
    const label = /^(?:裁判日期|判决日期|裁定日期|落款日期)\s*[:：]\s*(.+)$/.exec(line);
    if (label || (signature >= 0 && index > signature)) {
      const date = dateValue(label?.[1] || line);
      if (date) dateMatches.push({ value: date, line: index, excerpt: line, labeled: Boolean(label) });
    }
  });
  const labeledDates = dateMatches.filter(match => match.labeled);
  const possibleDates = labeledDates.length ? labeledDates : dateMatches;
  const date = new Set(possibleDates.map(match => match.value)).size > 1
    ? { note: "出现多个可能的日期，请核对裁判落款。" } : possibleDates[0] || {};

  let result = {};
  if (resultStart.length > 1) {
    result = { note: "发现多处裁判结果，请核对本案判项。" };
  } else if (resultStart.length === 1) {
    const start = resultStart[0];
    const contents = [start.value];
    for (const line of lines.slice(start.index + 1)) {
      if (/^(?:如不服|本[判裁]决为|本裁定为|如果未按|审\s*判[长员]|书\s*记\s*员|法官助理|人民陪审员)/.test(line) || dateValue(line)) break;
      if (line) contents.push(line);
    }
    const value = contents.filter(Boolean).join("\n");
    result = value.length > 1600
      ? { note: "裁判结果较长，请回原文核对后录入。" }
      : { value, line: start.index, excerpt: [lines[start.index], start.value ? "" : contents[1]].filter(Boolean).join(" ") };
  }
  return [caseNumber, court, type, date, plaintiff, defendant, result];
}

function decodeFile(buffer) {
  const signature = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 2));
  if (signature[0] === 0xff && signature[1] === 0xfe) return new TextDecoder("utf-16le").decode(buffer);
  if (signature[0] === 0xfe && signature[1] === 0xff) return new TextDecoder("utf-16be").decode(buffer);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("gb18030", { fatal: true }).decode(buffer);
  }
}

async function readPdf(data) {
  // The pinned Mozilla distribution and its worker are hosted with this site.
  const base = new URL("./pdfjs-6.5.438/", import.meta.url);
  const { getDocument, GlobalWorkerOptions } = await import(new URL("pdf.min.js", base).href);
  GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.js", base).href;
  const task = getDocument({
    data,
    cMapUrl: new URL("cmaps/", base).href,
    cMapPacked: true,
    isEvalSupported: false,
    useWasm: false,
    disableFontFace: true,
    enableXfa: false,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 20) throw new Error("PDF 超过 20 页，请选一段正文粘贴试用。");
    const pages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const { items } = await page.getTextContent();
      const text = items.map(item => (item.str || "") + (item.hasEOL ? "\n" : "")).join("");
      // Some embedded Chinese fonts return compatibility radicals for body characters.
      pages.push(text.replace(/[\u2E80-\u2FDF\uF900-\uFAFF]/gu, char => char === "⺠" ? "民" : char.normalize("NFKC")));
      page.cleanup();
    }
    const text = pages.join("\n").trim();
    if (!text) throw new Error("未读到 PDF 文字。扫描件请先转成可复制的文本再试。");
    return text;
  } finally {
    await task.destroy();
  }
}

async function readDemoFile(file, mapping = false) {
  const extension = file.name.split(".").pop().toLowerCase();
  if (!(mapping ? ["csv", "json"] : ["txt", "pdf"]).includes(extension)) {
    throw new Error(mapping ? "请选择 CSV 或 JSON 文件。" : "请选择 PDF 或 TXT 文件。");
  }
  const limit = mapping ? 1 : 8;
  if (file.size > limit * 1024 * 1024) throw new Error("文件超过 " + limit + " MB，请缩小文件再试。");
  const buffer = await file.arrayBuffer();
  const text = extension === "pdf" ? await readPdf(buffer) : decodeFile(buffer);
  if (!mapping && text.length > 60000) throw new Error("正文超过 60,000 字符，请选一段重试。");
  if (!text.trim()) throw new Error("没有读到可处理的文字。");
  return text;
}

function demoFileError(error) {
  if (error.name === "PasswordException") return "此 PDF 有密码保护，请复制可读取的正文后重试。";
  return /[\u3400-\u9fff]/.test(error.message) ? error.message : "无法读取文件，请换一份文件，或复制文字后粘贴。";
}

function downloadCsv(filename, rows) {
  const csv = rows.map(row => row.map(item => {
    const text = String(item ?? "");
    const safe = /^[\s\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const demo = document.querySelector("[data-project-demo]");
if (demo) {
  const mapping = demo.dataset.projectDemo === "mapping";
  const input = demo.querySelector("[data-demo-input]");
  const file = demo.querySelector("[data-demo-file]");
  const run = demo.querySelector("[data-demo-run]");
  const sample = demo.querySelector("[data-demo-sample]");
  const preset = demo.querySelector("[data-demo-preset]");
  const preview = demo.querySelector("[data-demo-preview]");
  const custom = demo.querySelector("[data-demo-custom]");
  const clear = demo.querySelector("[data-demo-clear]");
  const status = demo.querySelector("[data-demo-status]");
  const output = demo.querySelector("[data-demo-output]");
  const rows = demo.querySelector("[data-demo-rows]");
  const download = demo.querySelector("[data-demo-download]");
  let csvRows = [];

  function message(text, error = false) {
    status.textContent = text;
    status.toggleAttribute("data-error", error);
  }

  function reset() {
    rows.replaceChildren();
    csvRows = [];
    output.hidden = true;
    message("");
  }

  function row(label, value, detail) {
    const wrapper = document.createElement("div");
    const title = document.createElement("strong");
    wrapper.className = "demo-row";
    title.textContent = label;
    wrapper.append(title, value, detail);
    rows.append(wrapper);
  }

  function renderMapping(headers) {
    const selections = headers.map(header => {
      const select = document.createElement("select");
      const detail = document.createElement("small");
      select.setAttribute("aria-label", header.slice(0, 80) + "对应的文书字段");
      select.add(new Option("留空／待匹配", "-1"));
      mappingFields.forEach((field, index) => select.add(new Option(field.label, index)));
      select.value = suggestedField(header);
      row(header, select, detail);
      return { select, detail };
    });
    function refresh() {
      let matches = 0;
      const values = selections.map(({ select, detail }) => {
        const field = mappingFields[select.value];
        if (field) matches++;
        detail.textContent = field ? (field.sample || "此示例的来源链接为空") : "未匹配，导出时留空";
        detail.classList.toggle("needs-review", !field);
        return field?.sample || "";
      });
      csvRows = [headers, values];
      message("已匹配 " + matches + "／" + headers.length + " 列。可调整字段，CSV 会保留你的原始列名。");
    }
    selections.forEach(({ select }) => select.addEventListener("change", refresh));
    refresh();
  }

  function renderEntry(fields) {
    const lineNumbers = field => (field.lines || [field.line]).map(index => index + 1).join("、");
    let recognized = 0;
    fields.forEach((field, index) => {
      const value = document.createElement("span");
      const detail = document.createElement("small");
      value.textContent = field.value || "留空";
      if (field.value) {
        recognized++;
        detail.textContent = "输入文本第 " + lineNumbers(field) + " 行 · " + field.excerpt.slice(0, 180);
      } else {
        detail.textContent = "待复核 · " + (field.note || "未在正文中确认");
        detail.className = "needs-review";
      }
      row(entryLabels[index], value, detail);
    });
    csvRows = [
      [...entryLabels, "待复核字段", "原文位置（输入文本行号）"],
      [
        ...fields.map(field => field.value || ""),
        fields.map((field, index) => field.value ? "" : entryLabels[index]).filter(Boolean).join("、"),
        fields.map((field, index) => field.value ? entryLabels[index] + " 第 " + lineNumbers(field) + " 行" : "").filter(Boolean).join("；"),
      ],
    ];
    message("提取 " + recognized + "／" + entryLabels.length + " 项。请复核结果和留空字段。");
  }

  function render() {
    reset();
    try {
      if (mapping) {
        renderMapping(templateHeaders(input.value));
      } else {
        if (!input.value.trim()) throw new Error("请粘贴文书正文、选择文件，或先用示例。");
        if (input.value.length > 60000) throw new Error("正文超过 60,000 字符，请选一段重试。");
        renderEntry(extractFields(input.value));
      }
      output.hidden = false;
    } catch (error) {
      message(error.message, true);
    }
  }

  function loadPreset(showOutput) {
    if (input.disabled) return;
    file.value = "";
    custom.open = false;
    if (mapping) {
      const columns = mappingPresets[preset.value];
      preview.textContent = columns.join(" · ");
      input.value = columns.join(",");
    } else {
      const document = entryPresets[preset.value];
      preview.textContent = document.preview;
      input.value = document.text;
    }
    if (showOutput) render();
  }

  run.addEventListener("click", render);
  input.addEventListener("input", reset);
  sample.addEventListener("click", () => loadPreset(true));
  preset.addEventListener("change", () => loadPreset(true));
  document.querySelector("[data-demo-start]").addEventListener("click", () => loadPreset(true));
  clear.addEventListener("click", () => {
    file.value = "";
    input.value = "";
    reset();
    input.focus();
  });
  download.addEventListener("click", () => {
    if (csvRows.length) downloadCsv(mapping ? "文书查-字段对接示例.csv" : "文书查-案件台账.csv", csvRows);
  });
  file.addEventListener("change", async () => {
    const selected = file.files[0];
    if (!selected) return;
    reset();
    file.value = "";
    const controls = [input, file, run, sample, preset, clear];
    controls.forEach(control => { control.disabled = true; });
    message("正在浏览器内读取文件…");
    try {
      const text = await readDemoFile(selected, mapping);
      input.value = mapping ? templateHeaders(text).map(value => '"' + value.replace(/"/g, '""') + '"').join(",") : text;
      render();
    } catch (error) {
      message(demoFileError(error), true);
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  });
  loadPreset(window.location.hash === "#" + demo.id);
}

function withText(tag, text, className = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

function setupIntegrationDemo(panel) {
  const cases = [
    { caseNo: "（2025）演示民初1号", title: "买卖合同货款纠纷判决", court: "广东某人民法院", province: "广东", judgmentDate: "2025-01-07", cause: "买卖合同纠纷" },
    { caseNo: "（2025）演示民初2号", title: "租赁合同租金纠纷判决", court: "浙江某人民法院", province: "浙江", judgmentDate: "2025-08-14", cause: "租赁合同纠纷" },
    { caseNo: "（2024）演示民初3号", title: "买卖合同货款结算纠纷判决", court: "广东某人民法院", province: "广东", judgmentDate: "2024-11-18", cause: "买卖合同纠纷" },
  ];
  const keyword = panel.querySelector("[data-case-keyword]");
  const province = panel.querySelector("[data-case-province]");
  const year = panel.querySelector("[data-case-year]");
  const status = panel.querySelector("[data-case-status]");
  const output = panel.querySelector("[data-case-output]");
  const results = panel.querySelector("[data-case-results]");
  const response = panel.querySelector("[data-case-response]");

  function run() {
    const q = keyword.value.trim();
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    const matched = cases.filter(item => {
      const searchable = [item.title, item.cause, item.caseNo, item.court].join(" ").toLowerCase();
      return (!province.value || item.province === province.value) &&
        (!year.value || item.judgmentDate.startsWith(year.value)) &&
        tokens.every(token => searchable.includes(token));
    });
    results.replaceChildren();
    for (const item of matched) {
      const card = withText("div", "", "query-result");
      card.append(
        withText("strong", item.title),
        withText("p", item.caseNo + " · " + item.court),
        withText("p", item.judgmentDate + " · " + item.cause),
        withText("p", "来源状态：合成样本，没有原文链接"),
      );
      results.append(card);
    }
    const request = {
      q,
      ...(province.value && { province: province.value }),
      ...(year.value && { year_from: Number(year.value), year_to: Number(year.value) }),
    };
    response.textContent = JSON.stringify({
      request,
      response: {
        demo: true,
        total: matched.length,
        results: matched.map(item => ({ ...item, source_url: null, source_status: "synthetic_sample" })),
      },
    }, null, 2);
    status.textContent = matched.length ? "找到 " + matched.length + " 条示例记录。" : "没有符合条件的示例记录，请换一组查询条件。";
    output.hidden = false;
  }

  panel.querySelector("[data-case-run]").addEventListener("click", run);
  keyword.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) run();
  });
  for (const field of [keyword, province, year]) {
    field.addEventListener("input", () => {
      if (!output.hidden) status.textContent = "条件已更改，点查询更新结果。";
      output.hidden = true;
    });
  }
  document.querySelector("[data-enterprise-start]").addEventListener("click", run);
  if (window.location.hash === "#demo") run();
}

function setupBatchDemo(panel) {
  const sampleFiles = [
    { name: "分公司甲-判决书.txt（示例）", text: entryPresets.judgment.text },
    { name: "分公司乙-裁定书.txt（示例）", text: entryPresets.ruling.text },
  ];
  const aliases = [
    "案号,案件编号,案件号,case_no,case_number",
    "法院,审理法院,裁判法院,审判法院,法院名称,court,court_name",
    "文书类型,文书种类,document_type",
    "裁判日期,判决日期,裁定日期,judgment_date,document_date",
    "原告,申请人,原告/申请人,上诉人,plaintiff",
    "被告,被申请人,被告/被申请人,被上诉人,defendant",
    "裁判结果,判决结果,裁定结果,判项,ruling",
  ].map(group => group.split(",").map(normalizedHeader));
  const headers = panel.querySelector("[data-batch-headers]");
  const files = panel.querySelector("[data-batch-files]");
  const sample = panel.querySelector("[data-batch-sample]");
  const submit = panel.querySelector("[data-batch-run]");
  const status = panel.querySelector("[data-batch-status]");
  const output = panel.querySelector("[data-batch-output]");
  const documents = panel.querySelector("[data-batch-documents]");
  const ledgerButton = panel.querySelector("[data-batch-download]");
  const reviewButton = panel.querySelector("[data-batch-review]");
  let ledger = [];
  let review = [];

  function reset() {
    output.hidden = true;
    documents.replaceChildren();
    ledger = [];
    review = [];
    status.textContent = "";
    status.removeAttribute("data-error");
  }

  function documentRow(name, checked, reviewReason) {
    const card = withText("details", "", "batch-document");
    const needsReview = reviewReason || checked.some(column => !column.field?.value);
    const title = withText("summary", "");
    title.append(withText("span", name), withText("span", needsReview ? "待复核" : "字段齐全，可试导入", needsReview ? "batch-state needs-review" : "batch-state"));
    card.append(title);
    if (reviewReason) card.append(withText("p", reviewReason, "batch-error"));
    for (const { label, field } of checked) {
      const row = withText("div", "", "demo-row");
      const provenance = field?.value
        ? "输入文本第 " + (field.lines || [field.line]).map(index => index + 1).join("、") + " 行 · " + field.excerpt.slice(0, 160)
        : field?.note || (field ? "原文未确认" : "表头未匹配");
      row.append(withText("strong", label), withText("span", field?.value || "留空"), withText("small", provenance));
      card.append(row);
    }
    documents.append(card);
  }

  async function run(useDefault) {
    if (submit.disabled) return;
    reset();
    if (useDefault) {
      headers.value = headers.defaultValue;
      files.value = "";
      panel.querySelector("[data-batch-custom]").open = false;
    }
    const selected = Array.from(files.files);
    const batch = selected.length ? selected : sampleFiles;
    let columns;
    try {
      if (selected.length > 5) throw new Error("一次最多试 5 份文书，请减少文件数量。");
      columns = templateHeaders(headers.value);
    } catch (error) {
      status.textContent = error.message;
      status.setAttribute("data-error", "");
      return;
    }
    const indexes = columns.map(column => aliases.findIndex(group => group.includes(normalizedHeader(column))));
    const controls = [headers, files, sample, submit];
    controls.forEach(control => { control.disabled = true; });
    ledger = [columns];
    review = [["文件名", "案号", "待复核字段", "原因"]];
    try {
      for (const [position, item] of batch.entries()) {
        status.textContent = "正在处理 " + (position + 1) + "／" + batch.length + " 份文书…";
        let fields;
        try {
          const text = typeof item.text === "string" ? item.text : await readDemoFile(item);
          fields = extractFields(text);
        } catch (error) {
          const reason = demoFileError(error);
          review.push([item.name, "", "整份文书", reason]);
          documentRow(item.name, [], reason);
          continue;
        }
        const checked = columns.map((label, index) => ({ label, field: fields[indexes[index]] }));
        const missing = checked.filter(column => !column.field?.value);
        if (missing.length) {
          const reasons = missing.map(({ label, field }) => label + "：" + (field?.note || (field ? "原文未确认" : "表头未匹配")));
          review.push([item.name, fields[0].value || "", missing.map(item => item.label).join("、"), reasons.join("；")]);
        } else {
          ledger.push(checked.map(({ field }) => field.value));
        }
        documentRow(item.name, checked);
      }
      const ready = ledger.length - 1;
      const pending = review.length - 1;
      status.textContent = "处理 " + batch.length + " 份文书，" + ready + " 份可试导入，" + pending + " 份待复核。";
      ledgerButton.disabled = ready === 0;
      reviewButton.disabled = pending === 0;
      output.hidden = false;
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  }

  sample.addEventListener("click", () => run(true));
  submit.addEventListener("click", () => run(false));
  headers.addEventListener("input", reset);
  files.addEventListener("change", reset);
  ledgerButton.addEventListener("click", () => downloadCsv("文书查-台账试导入.csv", ledger));
  reviewButton.addEventListener("click", () => downloadCsv("文书查-待复核清单.csv", review));
  document.querySelector("[data-enterprise-start]").addEventListener("click", () => run(true));
  if (window.location.hash === "#demo") run(true);
}

const enterpriseDemo = document.querySelector("[data-enterprise-demo]");
if (enterpriseDemo?.dataset.enterpriseDemo === "integration") setupIntegrationDemo(enterpriseDemo);
if (enterpriseDemo?.dataset.enterpriseDemo === "batch") setupBatchDemo(enterpriseDemo);
