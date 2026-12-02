const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const scope = vm.createContext({ document: { querySelector: () => null } });
const source = fs.readFileSync(path.join(__dirname, "../assets/project-demos.js"), "utf8");
// The PDF loader is browser-only. Load the same parser without starting the UI.
vm.runInContext(
  source.replaceAll("import.meta.url", '"file:///project-demos.js"') +
    "\nthis.parser = { extractFields, templateHeaders, suggestedField };",
  scope,
);
const { extractFields, templateHeaders, suggestedField } = scope.parser;

const exampleLines = [
  "广东省广州市某区人民法院",
  "民 事 判 决 书",
  "（2025）粤0000民初1号",
  "原告广州甲科技有限公司，住所地广东省广州市。",
  "委托诉讼代理人：某某，某律师事务所律师。",
  "被告：广州乙制造有限公司。",
  "被告：广州丙贸易有限公司。",
  "原告诉请判令被告支付货款100万元及利息。",
  "本院认为，经核对交货验收单及对账单，应付货款为65万元。",
  "判决如下：",
  "一、被告广州乙制造有限公司支付货款65万元。",
  "二、驳回原告的其余诉讼请求。",
  "如果未按本判决指定期间履行给付金钱义务，应支付迟延履行期间的债务利息。",
  "审 判 员 王某",
  "二〇二五年十一月二十八日",
  "书记员 林某",
];
const example = exampleLines.join("\n");

test("reads parties without a colon and preserves all defendant source lines", () => {
  const fields = extractFields(example);
  assert.equal(fields[4].value, "广州甲科技有限公司");
  assert.equal(fields[5].value, "广州乙制造有限公司、广州丙贸易有限公司");
  assert.deepEqual(Array.from(fields[5].lines), [5, 6]);
  assert.match(fields[5].excerpt, /广州丙贸易有限公司/);
});

test("uses the signature date and returns the judgment, excluding the requested amount", () => {
  const fields = extractFields(example);
  assert.equal(fields[3].value, "2025-11-28");
  assert.equal(fields[6].line, 9);
  assert.match(fields[6].value, /65万元/);
  assert.doesNotMatch(fields[6].value, /100万元|迟延履行期间/);
});

test("leaves the judgment date empty when the only date is in the facts", () => {
  const text = exampleLines
    .flatMap((line, index) => index === 7 ? ["交易日期如下", "二〇二四年十月十一日"] : [line])
    .filter(line => line !== "二〇二五年十一月二十八日")
    .join("\n");
  assert.equal(extractFields(text)[3].value, undefined);
});

test("flags competing ruling blocks for review", () => {
  const text = example.replace("判决如下：", "判决如下：\n甲。\n裁定如下：");
  const ruling = extractFields(text)[6];
  assert.equal(ruling.value, undefined);
  assert.match(ruling.note, /多处/);
});

test("preserves the target column order and leaves unmapped columns for the user", () => {
  const columns = Array.from(templateHeaders("caseNo\t裁判日期\t审理法院\t判项审核人"));
  assert.deepEqual(columns, ["caseNo", "裁判日期", "审理法院", "判项审核人"]);
  assert.deepEqual(columns.map(suggestedField), [1, 4, 2, -1]);
});
