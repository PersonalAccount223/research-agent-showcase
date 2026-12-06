const nodes = [
  ["question", "提出问题", "业务输入", 8, 49],
  ["plan", "拆解任务", "主控 Agent", 24, 49],
  ["web", "查公开资料", "Tavily", 42, 23],
  ["kb", "查业务规则", "RAGFlow", 42, 49],
  ["db", "查订单数据", "MySQL", 42, 75],
  ["check", "核对证据", "主控 Agent", 61, 49],
  ["follow", "补查数据", "数仓 Worker", 69, 82],
  ["report", "生成报告", "带来源引用", 85, 49],
];
const edges = [
  ["question","plan"], ["plan","web"], ["plan","kb"], ["plan","db"],
  ["web","check"], ["kb","check"], ["db","check"], ["check","report"],
  ["check","follow",true], ["follow","check",true],
];
const scenarios = [
  {
    title: "商品 A 的投放要扩大吗？",
    name: "投放复盘",
    context: "对比活动周与上一周的表现，核对现有证据是否足以支持追加投放。",
    facts: [["访问量变化", "+20%"], ["活动周成交", "120 单"], ["退款率", "5%"]],
    jobs: ["核对推广变化", "找到扩量条件", "查看成交和退款"],
    evidence: [
      ["投放简报", "访问量比上周增长 20%。"],
      ["试运营手册", "扩大投放前，需核对活动期退款率。"],
      ["订单周报", "活动期成交 120 单，上周成交 100 单。"],
    ],
    gap: ["缺少退款单数", "退款汇总", "6 笔退款 ÷ 120 笔成交 = 5%"],
    recommendation: "先维持现有投放",
    rationale: "访问和成交都有增长。退款率为 5%，手册未给出扩量阈值，现有证据不足以支持加大投放。",
  },
  {
    title: "商品 B 可以报名下周促销吗？",
    name: "促销报名审核",
    context: "将当前可售库存与活动报名门槛比较，判断是否需要先补货。",
    facts: [["当前库存", "130 件"], ["报名门槛", "200 件"], ["库存缺口", "70 件"]],
    jobs: ["核对活动安排", "查询报名条件", "查看可售库存"],
    evidence: [
      ["活动简报", "平台活动预计持续 7 天。"],
      ["库存规则", "报名时至少需要 200 件可售库存。"],
      ["库存快照", "当前可售库存 130 件。"],
    ],
    recommendation: "暂缓报名",
    rationale: "可售库存比报名门槛少 70 件。确认补货后再决定是否报名。",
  },
].map(({ title, name, context, facts, jobs, evidence, gap, recommendation, rationale }) => {
  const evidenceRows = gap ? [...evidence, gap.slice(1)] : evidence;
  return {
    title, name, context,
    frames: [
      { id:"question", summary:"收到调研问题", input:title, output:"问题进入主控 Agent，等待拆解。" },
      { id:"plan", via:[["question","plan"]], summary:"主控拆成 3 项取证任务", input:title, output:jobs.join("\n") },
      { group:["web","kb","db"].map((id,i) => ({ id, via:[["plan",id]], summary:evidence[i][0]+"已返回", input:jobs[i], output:evidence[i].join(" · ") })) },
      { id:"check", via:[["web","check"],["kb","check"],["db","check"]], summary:gap ? "核对发现一项证据缺口" : "证据齐全，可生成报告", input:evidence.map(([name])=>name).join(" · "), output:gap ? gap[0]+"，发起定向补查。" : "报名门槛、当前库存均已确认。", warning:Boolean(gap) },
      ...(gap ? [
        { id:"follow", via:[["check","follow"]], summary:"补查返回退款率 5%", input:gap[0], output:gap.slice(1).join(" · "), warning:true },
        { id:"check", via:[["follow","check"]], summary:"退款数据回到主控，复核完成", input:gap[2], output:"补齐退款率。现有资料仍未提供明确的扩量阈值。" },
      ] : []),
      { id:"report", via:[["check","report"]], summary:"交付带来源的调研报告", input:evidenceRows.map(([name])=>name).join(" · "), output:recommendation+"。"+rationale },
    ],
    result:{ value:recommendation, description:rationale, facts, headers:["证据来源","关键发现"], rows:evidenceRows },
  };
});
