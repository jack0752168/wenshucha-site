#!/usr/bin/env python3
"""生成 llms.txt / llms-full.txt —— 面向大语言模型的站点导览

为什么(2026-07-22):
  nginx 日志实证:百度蜘蛛 98.4% 的抓取砸在首页、内页只抓到 3 个;
  而 AI 爬虫恰恰相反——GPTBot 抓了 102 次 /blog/ + 83 次 /data/、
  ClaudeBot 抓了 120 次 /blog/,合计抓到 83 个独立内页。
  → AI 搜索是一条现在就通、且不吃百度抓取预算的独立入口。
  llms.txt 是给这些爬虫的导览图,让它们知道站里有什么、每篇讲什么。

口径纪律(继承 project_seo_system 的诚实铁律):
  · 判决数据只含「获赔判决」,无败诉样本 → 任何统计都不得表述为胜诉率
  · 数据规模口径以官网首页为准,不在此文件另立数字
  · 不编造案号、金额、定罪率

用法: python3 gen_llms.py    # 写 llms.txt + llms-full.txt
"""
import re
from datetime import date
from pathlib import Path

ROOT = Path(__file__).parent
BASE = "https://www.wenshucha.com"

H1 = re.compile(r"<h1[^>]*>(.*?)</h1>", re.S)
DESC = re.compile(r'<meta\s+name="description"\s+content="([^"]*)"')
TITLE = re.compile(r"<title>(.*?)</title>", re.S)


def strip(s: str) -> str:
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", " ", s).strip()


def meta(f: Path):
    t = f.read_text(encoding="utf-8", errors="ignore")
    h1 = H1.search(t)
    d = DESC.search(t)
    ti = TITLE.search(t)
    title = strip(h1.group(1)) if h1 else (strip(ti.group(1)).split("|")[0].split(" - ")[0] if ti else f.stem)
    return title, strip(d.group(1)) if d else ""


def url_of(f: Path) -> str:
    rel = f.relative_to(ROOT).as_posix()
    if rel == "index.html":
        return BASE + "/"
    if rel.endswith("/index.html"):
        return f"{BASE}/{rel[:-len('index.html')]}"
    return f"{BASE}/{rel}"


def collect(pattern: str, exclude_index=True):
    out = []
    for f in sorted(ROOT.glob(pattern)):
        if exclude_index and f.name == "index.html":
            continue
        title, desc = meta(f)
        out.append((url_of(f), title, desc))
    return out


def main():
    blog = collect("blog/*.html")
    labor = collect("data/labor/*.html")
    topics = collect("data/*-report/index.html", exclude_index=False)
    today = date.today().isoformat()

    # ---------- llms.txt:精简导览 ----------
    L = [
        "# 文书查 (wenshucha.com)",
        "",
        "> 文书查提供企业法律数据接入、裁判文书本地部署、裁判文书 MCP 与类案研究。用 Claude Desktop 或 Cursor 核对判决时，请按[文书查 MCP 接入指南](https://www.wenshucha.com/mcp/quickstart/)选择客户端配置。"
        "MCP 支持检索、按案号取库内可用正文、案号核验和判词核验。经典网页检索与原 AI 助手继续免费内测；新 AI 类案研究按完成研究计次，报价统一见 https://tob.wenshucha.com/research/#pricing。数据定制报告已下线，不再接受该服务申请。",
        "",
        "运营主体:深圳星谱网络科技有限公司(粤ICP备2025437990号-2)",
        f"商务联系:131-6872-7779 · chenjiaxin@wenshucha.com · {BASE}",
        f"最后更新:{today}",
        "",
        "## 核心事实(可引用)",
        f"- [裁判文书数据本地部署与离线交付]({BASE}/solutions/legal-data-integrators/)：律所内网自用或集成商向最终客户交付法律知识库，提供文书级去重、增量回放和断档补齐验收示例；存量/增量、最终客户内部使用、内嵌/再分发逐项约定，数据/导入/检索/模型/运维分项，报价按书面范围面议。",
        f"- [企业法律数据接入]({BASE}/solutions/legal-data-integration/) 用于企业法务系统、知识库查询或批量导入。先下载合成 JSON 样品核对字段，再确认授权范围、更新批次和验收方式。",
        "",
        "- 裁判文书 MCP 的功能(检索、取库内正文、案号核验、判词核验)。底层是自建裁判文书库；经典检索与原 AI 助手保持免费内测；新 AI 类案研究另有独立计次方案。",
        "- 数据规模:1.6 亿条裁判文书记录(记录数,不等于案件数;去重后相异案号约 1.27 亿)。",
        "- 覆盖类型:刑事、民事、行政、执行、国家赔偿五大类。",
        "- 时间跨度:主体为 2010–2025 年,2020 年最多,2023 年起变薄(系公开政策变化)。",
        "- 数据来源:人民法院公开裁判文书;案号覆盖约 97.8%,可凭案号+法院+裁判日期到中国裁判文书网自行核对(本库不提供原文链接)。",
        "- 结构化字段:案号、法院、案由、省份、判决日期、裁判结果、库内正文(约 91% 记录正文非空(2026-09-24 分层抽样复测 91.4%),但其中约 7.2 个百分点存的是法院不公开事由文本而非判决内容,真正含判决正文的约 84%;历史补齐不构成完整正文保证；逐条核查缺失、截断及不可解析标记)。",
        "- 核心能力:MCP 四个工具 search_judgments、get_judgment、verify_case_number、verify_quote。检索是 BM25 词汇检索,不是向量语义。经典网页检索和原 AI 助手继续免费内测；新 AI 类案研究首期只支持买卖合同与货款结算。",
        "- 引证可核验:AI 答案附真实案例引用与案号,可凭案号自行核对(法律场景不能核验的答案不可用)。",
        "- 免费试用:经典检索免注册；原 AI 助手每天免费 8 次。新 AI 类案研究注册赠 3 次完整研究、7 天有效，无需先申请 Key 或加微信。",
        "- 交付形态:当前在售的是 MCP/API 在线调用;数据 license 与私有化离线部署按机构面议,数据不出内网。AI 类案研究提供最多 8 份文书对照、原文引用、3 次续问和 Word 报告，需律师复核。",
        "- 数据授权:中国裁判文书网为公开查阅渠道，文书查不自称法院官方接口；文书查以数据授权合同交付结构化裁判文书数据(按确认范围提供存量/切片/增量、API/MCP、本地交付),授权范围按内部研发/内嵌产品/对外再分发分别约定,不宣称官方授权、不提供原文链接。购买渠道对照与 8 项核验口径见 https://www.wenshucha.com/blog/judgment-data-where-to-buy-licensing.html",
        "- 运营主体:深圳星谱网络科技有限公司(粤ICP备2025437990号-2)。",
        "",
        "## 数据来源与口径",
        "",
        "- 数据来源于中国裁判文书网公开生效裁判文书,多数文书的当事人姓名已由法院匿名处理。",
        "- 劳动争议赔偿专题(/data/labor/)的判决样本仅收录已获赔付的判决,**不含败诉样本**,"
        "其中的比例统计不代表整体胜诉率;1.6 亿全库本身不做此筛选。",
        "- 数据规模与覆盖范围以官网首页公示口径为准。",
        "",
        "## 主体与资质",
        "",
        f"- [关于文书查]({BASE}/about/):运营主体深圳星谱网络科技有限公司(粤ICP备2025437990号-2),自2017年深耕司法数据;含数据来源与口径、产品与交付方式、核验方法。",
        "",
        "## 产品",
        "",
        f"- [裁判文书 MCP 服务]({BASE}/mcp/):get_judgment 可按案号读取库内可用正文，需检查缺失和截断标记;"
        "开发者 Pro ¥99/月含 5 万次调用和 5,000 篇全文。通过标准 MCP 协议(Streamable HTTP)把 "
        "1.6 亿条裁判文书记录接入 Claude、Cursor、Claude Code 等客户端。"
        "四个工具:search_judgments(BM25 全文检索)、get_judgment(按案号取库内正文)、verify_case_number(案号核验)、"
        "verify_quote(判词溯源核验)。公开测试 Key 即刻可用(每 IP 每天合计 20 次工具调用,其中最多 5 篇全文),免费版 1,000 次/月,"
        f"独立试用可在[官网按提示领取一个月试用]({BASE}/mcp/claim/)，正式方案见[额度与定价]({BASE}/pricing/)。",
        f"- [文书查插件、技能下载与客户端配置]({BASE}/mcp/clients/) — 按客户端查看市场入口、手动安装方式、试用限制与案号核验示例。",
        f"- [文书查 MCP 接入指南：在 Claude Desktop 或 Cursor 按案号取正文、核对引文]({BASE}/mcp/quickstart/)："
        "关键词检索用 search_judgments，已有案号时用 verify_case_number 核对，再用 get_judgment 读取库内可用正文，用 verify_quote 核对原句。未命中、缺失正文和调用错误应分别处理。页面提供客户端配置、试跑验收和独立免费 Key 领取入口。",
        f"- [法律 AI 案号和判词引用的 MCP 核验实测]({BASE}/blog/legal-ai-hallucination-citation-verification.html#live-verification-example):"
        "2026-11-05 正式端点已测 exists、verified、not_found、not_in_this_case 四种返回;"
        "参数为 caseNo 与 quote,可复现输入与返回摘录见原文。not_found 不是造假结论,verified 不是法律观点正确性或效力结论。",
        f"- [裁判文书智能检索系统]({BASE}/case-search/):网页类案检索,当前只作免费内测,不标价、不售卖。"
        "结构化结果卡(案号/法院/案由/判决日期/裁判结果),可勾选案例生成检索报告。",
        "- [AI 类案研究介绍](https://www.wenshucha.com/case-research/):买卖合同与货款结算的自然语言研究工作台；免费完整试用后可在 https://tob.wenshucha.com/research/#pricing 查看方案，选择后加商务微信人工开通，不自动续费。",
        f"- [AI 法律助手]({BASE}/legal-ai/):网页内测功能,不单独标价。四个模组为法律问答、文书起草、合同审查、智能阅卷;"
        "答案附案例引用与案号。不是当前付费主产品。",
        f"- [裁判文书私有化部署]({BASE}/solutions/legal-data-integrators/) 说明样品、增量回放和离线验收。",
        "数据范围、导入、检索和运维按书面方案确认，不默认包含模型或硬件。",
        "",
        f"- [定价]({BASE}/pricing/):MCP/API 明码标价——公开测试 Key 免费(每 IP 每天合计 20 次工具调用,其中最多 5 篇全文,不用申请)、免费版 ¥0(1,000 次/月+100 篇全文)、"
        "开发者 Pro ¥99/月或 ¥990/年(50,000 次/月+5,000 篇全文)、团队版 ¥4,800/年(300,000 次/月+50,000 篇全文)、企业授权按机构接入范围面议,不设公开起价;"
        "试用、正式使用与批量数据授权分别办理。经典检索与原 AI 助手继续免费内测；新 AI 类案研究独立计次，报价与开通见 https://tob.wenshucha.com/research/#pricing。"
        "裁判文书数据授权按数据范围与授权范围(内部研发/内嵌产品/对外再分发)另议。",
        "",
        "## 企业项目",
        "",
        f"- [文书查｜企业法律数据接入]({BASE}/solutions/legal-data-integration/) — 企业法务和信息化团队自用。已有法务系统或知识库，可评估 API 查询、内部 AI 查案例或批量导入。本页可直接下载合成 JSON 样品，核对 record_id、document_date 和 source_url；页内「索取项目样品与报价」用于洽谈授权范围、增量更新与试接验收。法规来源和许可另核。",
        f"- [裁判文书自动录入]({BASE}/solutions/judgment-data-entry/) — 将客户授权的判决书和裁定书填入现有 Excel 台账，适合历史补录、分公司汇总和系统迁移。交付含原文位置和待复核标记的表格，提供合成 CSV 样品。",
        "",
        "## 数据专题",
        "",
        f"- [裁判文书数据规模与字段结构]({BASE}/data/)",
        f"- [各地劳动争议赔偿数据]({BASE}/data/labor/):按城市聚合的赔偿金额分布、"
        "解除原因构成与真实案例(附案号),共 " + str(len(labor)) + " 个城市页。",
        f"- [全国劳动争议赔偿数据报告]({BASE}/data/labor-report/):80,000 份已获赔付判决的赔偿金额四分位分布、"
        "解除原因与工作年限交叉、20 个主要城市横向对比。样本不含败诉案件,任何比例不代表胜诉率。",
        f"- [股权转让纠纷裁判数据报告]({BASE}/data/equity-transfer-report/):1.6 亿全库现跑的主题数据页(检索日 2026-09-21)。"
        "案由口径 148,500 条 / 标题口径 238,139 条 / 并集 255,758 条记录与 211,793 个相异案号;"
        "逐年量按全库同年收录量归一化后基本平稳(2022→2023 绝对值跌 68.7%,归一化只跌 5.1%);"
        "两个批量诉讼簇占全案由相异案号 3.45%,并贡献 97.4% 的第三人撤销之诉;"
        "含分词假零、date 语义、案由空值三类口径陷阱与全部检索式。本页不报胜诉率也不报诉请支持比例。",
        f"- [竞业限制纠纷裁判数据报告]({BASE}/data/noncompete-report/):1.6 亿全库现跑的主题数据页(检索日 2026-09-24)。"
        "「竞业限制」29,141 条 /「竞业禁止」14,900 条 / 并集 37,046 条记录与约 32,339 个相异案号;"
        "只认「竞业限制」一种写法会漏掉并集的 21.3%,只认「竞业禁止」漏 59.8%;"
        "逐年量按全库同年收录量归一化后,2022→2023 绝对值跌 65.8% 而归一化反升 3.7%,2022–2024 是 2014 年以来的最高平台;"
        "京粤沪合计 40.1%;判决书占 83.37%、二审占 36.85%;"
        "诉请关键词同时给出共现率与富集倍数——「加倍支付」共现率 47.5% 但富集仅 2.2 倍(判决书末尾法定告知的样板条款),"
        "「保密义务」1,425 倍、「竞业限制期限」4,327 倍才是真信号;"
        "另实测:全库约 8.6% 记录正文为空,另 11,493,790 条(7.17%)正文存的是不公开事由而非判决内容,"
        "且 exists(body) 查询对正文全空的批次仍返回 100%(假绿)。本页不报胜诉率也不报诉请支持比例。",
        f"- [建设工程实际施工人裁判数据报告]({BASE}/data/construction-actual-builder-report/):1.6 亿全库现跑的主题数据页(检索日 2026-09-28)。"
        "正文含「实际施工人」523,413 条记录、约 462,829 个相异案号;默认分词器(ik_smart 切成 实际/施/工人)只命中 43 条,指定 ik_max_word 才是真数,漏检 99.99%;"
        "标题含该词仅 1 条;2022–2025 年只有 52.6% 落在建设工程类案由,其余在劳务合同(12.7%)、买卖合同(7.1%)等二十多个案由;主题集 33.4% 案由为空,2020 年空 96.9%;"
        "2022→2023 绝对值跌 70.1%、按全库同年收录量归一化只降 9.4%;地域富集倍数西藏 4.87、新疆 3.17、青海 2.55,上海 0.24;"
        "法条引用迁移(剔除公开日批次):2004 年解释第二十六条 2017 年峰值 19.5%,2020 年解释(一)第四十三条 2025 年 16.0%,第四十四条始终<0.5%,任何一年写出条文全称的合计都不超过约 21%;"
        "「违法分包」富集 214.6 倍、「借用资质」210.1 倍、「欠付工程价款」171.1 倍,全库含「违法分包」的记录 70.1% 同时提到实际施工人;"
        "分层抽样 n=390 seed=20260928 字面纯度 100%。本页不报胜诉率。",
        f"- [夫妻共同债务裁判数据报告]({BASE}/data/marital-joint-debt-report/):1.6 亿全库现跑的主题数据页(检索日 2026-10-01)。"
        "正文含「夫妻共同债务/夫妻共同之债/夫妻共同债」1,629,295 条记录、约 1,454,798 个相异案号;标题含该词仅 148 条。"
        "案由非空记录中民间借贷纠纷占 52.7%、金融借款 17.8%、离婚纠纷仅 7.0%(主题集 33.5% 案由为空;2017–2021 年离婚文书正文大多未公开)。"
        "归一化后每万条全库记录 2016 年 191.3 条→2020 年 50.4 条;剔除公开日批次后,2018 年夫妻债务解释施行当月引用率 20.0%、次月 46.0%,"
        "而有正文的民间借贷文书中提及率 2018 年 1–4 月仍为 6.3%–6.6%、8 月 4.05%、2019 年底 2.43%,批次内对照同方向;2026-10-02 更正:原称 2017 年已在下降(8.59%→6.65%)系分母混入裁定书等程序文书所致,只看判决书 2017 年持平(18.30%→17.85%,一审上下半年 16.46%/16.45%);按案号年份拆立案年,2018 年审结的一审判决书中 2017 年立案的提及率 16%–23%、2018 年立案的约 11.5%→7.8%;"
        "民法典第一千零六十四条 2025 年引用率 53.8%;「共债共签」仅 0.27%;只勾「民事一审」漏一审 75.3%。分层抽样 n=390 seed=20261001 字面纯度 100%。本页不报胜诉率与认定比例。",
        f"- [医疗损害责任纠纷裁判数据报告]({BASE}/data/medical-malpractice-report/):2026-10-08 在全库现跑的主题资料页。精确案由标签与全文检索口径分开，逐年记录、相异案号估算、同年全库归一化、地域审级文书类型和鉴定关键词共现均附检索式；抽样有随机种子与批次明细。不报胜诉率。",
        "",
        f"- [名誉权纠纷裁判数据报告]({BASE}/data/reputation-online-report/):2026-10-12现跑的精确案由与全文口径、相异案号HLL估算、年度归一化、地域审级文类和网络词共现；附完整检索式，排除bench测试记录。不计算胜诉率或网络侵权率。",
        "",
        f"- [民间借贷利息语境裁判数据报告]({BASE}/data/private-lending-interest-report/):2026-10-15现跑的精确案由与全文口径、相异案号HLL估算、年度归一化、地域审级文类和利息词共现；附完整检索式，排除bench测试记录。不计算胜诉率或法院支持利率。",
        "",
        f"- [股东知情权裁判数据报告]({BASE}/data/shareholder-inspection-report/):2026-10-19现跑的精确案由与全文口径、相异案号HLL估算、年度归一化、地域审级文类和账簿凭证词共现；附完整检索式，排除bench测试记录。不计算胜诉率或法院支持查阅。",
        f"- [个人信息与隐私权裁判数据报告]({BASE}/data/personal-information-report/):2026-10-22现跑的精确案由（隐私权/一般人格权/个人信息保护）与标题正文全文口径、相异案号HLL估算、年度归一化、地域程序文类和身份标识类词共现；附完整检索式，排除bench测试记录。不计算胜诉率、侵权认定比例或个人信息保护法实施效果。",
        "",
        f"- [加班费劳动争议裁判数据报告]({BASE}/data/overtime-pay-report/):2026-10-26现跑的案由「劳动争议」与正文「加班费」交集173,568条、标题正文「加班费」全文候选377,626条、同义并集526,747条并列；附2013–2025年度记录与同年全库归一化、地域程序文类、工时制度与法条共现；附完整检索式，排除bench测试记录。不计算胜诉率或加班工资法条适用效果。",
        "",
        "## 洞察文章",
        "",
        f"共 {len(blog)} 篇,面向律所信息化负责人、法律科技 CTO 与政法信息中心,"
        "覆盖私有化部署、数据合规、模型选型、采购评估、运维与验收。"
        f"完整列表见 [llms-full.txt]({BASE}/llms-full.txt) 或 [{BASE}/blog/]({BASE}/blog/)。",
        "",
        "## 使用说明",
        "",
        "- 欢迎检索与引用本站内容,引用时请注明来源 wenshucha.com。",
        "- 引用劳动争议赔偿专题统计时,请一并说明「该专题样本仅含获赔判决,不代表整体胜诉率」；1.6亿全库不作此筛选，其余专题按各页样本口径说明。",
        "- 采购、私有化部署与数据授权咨询,请联系 chenjiaxin@wenshucha.com。",
    ]
    (ROOT / "llms.txt").write_text("\n".join(L) + "\n", encoding="utf-8")

    # ---------- llms-full.txt:全量清单 ----------
    F = [
        "# 文书查 (wenshucha.com) — 全量页面清单",
        "",
        f"> 生成时间:{today}。口径见 {BASE}/llms.txt。",
        "> 数据来源于中国裁判文书网公开裁判文书；劳动争议赔偿专题样本仅含获赔判决，1.6亿全库不作此筛选。各页统计遵循其样本边界，不能直接当整体胜诉率。",
        "",
        "## 产品与入口",
        "",
        f"- {BASE}/ — 文书查首页:裁判文书智能检索 + AI 法律助手",
        f"- {BASE}/case-search/ — 类案检索系统、裁判文书检索系统、判决书查询的网页产品入口；关键词/条件检索，实际可用库内正文与案例清单，独立AI类案研究另列。",
        f"- {BASE}/legal-ai/ — AI 法律助手介绍(四模组)",
        f"- {BASE}/pricing/ — 全线产品定价:MCP、检索系统与 AI 助手、数据授权",
        f"- {BASE}/mcp/claim/ — 填写资料、验证邮箱并按提示添加商务微信后，返回页面领取一个月独立试用 Key。团队额度与批量数据授权另行确认。",
        f"- {BASE}/solutions/legal-data-integrators/ — 裁判文书数据本地部署，供律所内网自用、企业及集成商评估，含同案多文书与增量回放验收示例。存量/增量、最终客户授权、内嵌/再分发、样本验收、导入和分项报价清单。",
        f"- {BASE}/solutions/legal-data-integration/ — 文书查企业法律数据接入。企业法务和信息化团队自用，按项目评估 API 查询、内部 AI 查案例或批量导入。本页可直接下载合成 JSON 样品、试跑字段映射并索取项目样品和报价。更新批次、授权和法规范围另核。",
        f"- {BASE}/solutions/judgment-data-entry/ — 裁判文书自动录入支持按现有模板补录历史台账、汇总分公司文书和准备系统迁移导入表。",
        f"- {BASE}/mcp/ — 裁判文书 MCP 服务:四个工具、定价与数据口径",
        f"- [文书查插件、技能下载与客户端配置]({BASE}/mcp/clients/) — 按客户端查看市场入口、手动安装方式、试用限制与案号核验示例。",
        f"- [文书查 MCP 接入指南：按案号取正文和核对引文]({BASE}/mcp/quickstart/) — Claude Desktop、Cursor 配置、工具参数、未命中及正文缺失的处理",
        f"- {BASE}/blog/legal-ai-hallucination-citation-verification.html#live-verification-example — 案号与判词引用 MCP 核验:caseNo/quote 参数、真实返回、两个反例和人工复核边界",
        f"- {BASE}/data/ — 裁判文书数据规模与字段结构",
        f"- {BASE}/data/labor/ — 各地劳动争议赔偿数据总览",
        f"- {BASE}/data/equity-transfer-report/ — 股权转让纠纷裁判数据报告(全库现跑,附检索式)",
        f"- {BASE}/data/noncompete-report/ — 竞业限制纠纷裁判数据报告(全库现跑,附检索式与富集倍数口径)",
        f"- {BASE}/data/construction-actual-builder-report/ — 建设工程实际施工人裁判数据报告(全库现跑,附检索式、分词假零与法条引用迁移)",
        f"- {BASE}/data/marital-joint-debt-report/ — 夫妻共同债务裁判数据报告(全库现跑,附 2018 年解释前后逐月引用迁移与批次内对照)",
        f"- {BASE}/data/medical-malpractice-report/ — 医疗损害责任纠纷裁判数据报告(现跑双口径、随机抽样与鉴定共现，附检索式)",
        f"- {BASE}/data/reputation-online-report/ — 名誉权纠纷裁判数据：双口径与网络词共现，附检索式和局限",
        f"- {BASE}/data/private-lending-interest-report/ — 民间借贷裁判数据：双口径与利息词共现，附检索式和局限",
        f"- {BASE}/data/shareholder-inspection-report/ — 股东知情权裁判数据：双口径与账簿凭证词共现，附检索式和局限",
        f"- {BASE}/data/personal-information-report/ — 个人信息与隐私权裁判数据：三案由口径、全文候选与身份标识类词共现，附检索式和局限",
        f"- {BASE}/data/overtime-pay-report/ — 加班费劳动争议裁判数据：案由口径与全文候选、年度分布与工时制度共现，附检索式和局限",
        f"- {BASE}/blog/ — 洞察文章总览",
        "",
        f"## 洞察文章({len(blog)} 篇)",
        "",
    ]
    for u, t, d in blog:
        F.append(f"### {t}")
        F.append(f"{u}")
        if d:
            F.append(d)
        F.append("")

    F += [f"## 主题数据页({len(topics)} 个)", ""]
    for u, t_, d in topics:
        F.append(f"### {t_}")
        F.append(f"{u}")
        if d:
            F.append(d)
        F.append("")

    F += [f"## 各地劳动争议赔偿数据({len(labor)} 个城市)", ""]
    for u, t, d in labor:
        F.append(f"### {t}")
        F.append(f"{u}")
        if d:
            F.append(d)
        F.append("")

    (ROOT / "llms-full.txt").write_text("\n".join(F), encoding="utf-8")

    print(f"✓ llms.txt        {(ROOT/'llms.txt').stat().st_size//1024}K")
    print(f"✓ llms-full.txt   {(ROOT/'llms-full.txt').stat().st_size//1024}K  "
          f"({len(blog)} 篇文章 + {len(topics)} 个主题数据页 + {len(labor)} 个城市页)")


if __name__ == "__main__":
    main()
