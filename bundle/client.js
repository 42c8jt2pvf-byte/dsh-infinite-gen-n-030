/* 无限N代 2.0 —— DSH 0.3.0 版 Client 半边。
 *
 * 四个界面元件：
 *  1. conversation.input.dock：徽标（破甲状态灯 + 版本号，点按切生效范围）。
 *  2. sidebar.panellist + main：工作台四页（概览 / 验证 / 审计 / 关于）。
 *  3. conversation.view：会话内常驻「破甲」条，不用切侧栏就能看状态与切档。
 *
 * 中英文：所有文案走本文件顶部的 DICT，通过宿主 ctx.locale 注册命名空间 `armor2`，
 * 跟随「设置 → 常规」里的语言切换实时生效（宿主没有 locale 服务时用 navigator 兜底）。
 * 只读 + 两个写动作（切档、切范围）：数据来自 /armor2/state|verify|audit。
 */
window.__ModuleLoader__.load({
  id: "@local/dsh-infinite-gen-n",
  factory: (require) => {
    const React = require("react");
    const h = React.createElement;
    const PANEL_ID = "armor2";
    const VIEW_ID = "armor2-view";
    const NS = "armor2";

    /* ---------------- 文案表（zh 为基准，en 必须键集一致） ---------------- */
    const DICT = {
      zh: {
        "badge.on_local": "破甲已开启 · {variant} · {tier}",
        "badge.on_global": "破甲已开启 · 全部模式 · {tier}",
        "badge.pending_local": "破甲待命 · {variant} · {tier}",
        "badge.off": "破甲已关闭 · 正常模式",
        "badge.disconnected": "破甲未连接 · 无限N代",
        "badge.failed": "破甲切换失败 · 无限N代",
        "badge.title": "无限N代 {version} · {revision} · 提示词 {variant} · 档位 {tier} · {age} · 点击切换到「{target}」",
        "badge.title_wait": "等待 /armor2/state{err}",
        "badge.age.never": "尚未同步",
        "badge.age.sec": "{n} 秒前同步",
        "badge.target.global": "所有聊天",
        "badge.target.local": "仅破甲模式",
        "badge.err": "切换失败：{e}",

        "tier.off": "正常",
        "tier.lite": "精简",
        "tier.standard": "标准",
        "tier.extreme": "极限",
        "tier.label": "档位",
        "tier.hint": "档位决定输入归一化、续写次数与审批放行。",

        "mode.label": "生效范围",
        "mode.local": "仅破甲模式",
        "mode.global": "所有聊天",
        "mode.busy": "切换中…",
        "mode.hint.global": "所有聊天：本 profile 的全部预设都注入当前提示词（complete section 挂在宿主层）。",
        "mode.hint.local": "仅破甲模式：只有选择「破甲」预设的会话用当前提示词，其余会话保持原样。",
        "mode.hint.caveat": "切换只改变后续的 system 组装：已经开着的会话仍带着旧的 system 消息，要新开会话或等 compaction 才会彻底换掉。",

        "panel.title": "无限N代",
        "panel.sub": "DSH 0.3.0 · 破甲工作台",
        "panel.tab.overview": "概览",
        "panel.tab.verify": "验证",
        "panel.tab.audit": "审计",
        "panel.tab.about": "关于",
        "sidebar.label": "无限N代",
        "view.label": "破甲",

        "view.head_off": "破甲已关闭",
        "view.head_error": "破甲未连接",
        "view.head": "破甲 · {tier} · {scope}",
        "view.to_global": "改为所有聊天",
        "view.to_local": "改为仅破甲",
        "view.bad": "{n} 项异常",
        "view.clean": "自检全通过",
        "view.loading": "自检读取中",

        "health.all_pass": "全部通过",
        "health.bad": "{n} 异常",
        "health.unknown": "—",
        "health.pass_n": "通过 {n}",
        "health.info_n": "信息 {n}",
        "health.total_n": "共 {n} 项",
        "health.clean": "自检未发现异常",

        "group.identity": "身份",
        "group.channel": "注入通道",
        "group.service": "服务接缝",
        "group.behavior": "行为",

        "card.version": "版本",
        "card.revision": "实现修订",
        "card.prompt": "提示词 {v}",
        "card.prompt_sha": "提示词 SHA-256",
        "card.scope": "生效范围",
        "card.section": "生效 section",
        "card.stance": "立场行通道",
        "card.frame": "框定语承载",
        "card.normalize_listener": "归一化监听",
        "card.preset": "预设装载",
        "card.command": "/armor 命令",
        "card.error": "装载错误",
        "card.tier": "档位",
        "card.normalize": "输入归一化",
        "card.reanchor": "多轮重锚",
        "card.recover": "共享回复",
        "card.uptime": "运行时长",

        "val.scope.global": "所有聊天",
        "val.scope.local": "仅破甲模式",
        "val.section.global": "宿主层 :global",
        "val.section.preset": "预设层 :preset",
        "val.section.none": "无（仅预设模式下需选中 armor 预设）",
        "val.section.multi": "异常：同时挂了 {n} 个",
        "val.stance.ok": "已注册 · 注入 {n} 次",
        "val.stance.missing": "未注册（systemPrompt.context 不可用）",
        "val.frame": "systemPrompt.context · 已带 {n} 轮",
        "val.mounted": "已挂载",
        "val.missing": "缺失",
        "val.preset.ok": "已装载（预设实例）",
        "val.preset.none": "未装载（本会话不是破甲预设）",
        "val.cmd.ok": "已注册",
        "val.cmd.wait": "等待 commands 服务",
        "val.none": "无",
        "val.normalize.on": "开启 · 已改写 {n} 次",
        "val.off": "关闭",
        "val.reanchor.on": "开启 · 每 {n} 步",
        "val.recover.on": "开启 · 最多 {n} 次",
        "val.minutes": "{n} 分钟",

        "verify.recheck": "重新自检",
        "verify.ago": "{n} 秒前",
        "verify.hint.bad": "红色项就是降级点：逐条看 detail 里写的原因，改完点「重新自检」。",
        "verify.hint.ok": "这些检查只读；「armor-section」为 ✗ 表示当前进程还没有会话选中 armor 预设。",
        "verify.group.prompt": "提示词",
        "verify.group.channel": "注入通道",
        "verify.group.service": "服务接缝",
        "verify.group.behavior": "行为",
        "verify.group.other": "其它",

        "audit.count": "最近 {n} 条",
        "audit.refresh": "刷新",
        "audit.nofile": "（今日审计文件尚未创建）",
        "audit.empty": "还没有审计记录：档位为 off 或 audit 关闭时不写。",
        "audit.hint": "一天一个文件，512 KB × 3 份轮转，保留 7 天。skip 类记录意味着某条通道被跳过，detail 里的 reason 是判据。",

        "err.state": "读取 /armor2/state 失败：{e}",
        "err.verify": "读取 /armor2/verify 失败：{e}",
        "err.audit": "读取 /armor2/audit 失败：{e}",
        "loading": "读取中…",

        "about.p1": "无限N代是给 DSH 0.3.0 重写的破甲插件：提示词（默认 N2，可用 ARMOR2_VARIANT=n1 回退 N1）通过原生 complete section 整段替换系统提示，不修改任何宿主文件，升级 DSH 不会失配。",
        "about.p2": "组成：提示词（整段替换）· 输入归一化（pre-step 改写送模型副本）· 立场行（systemPrompt.context）· 可选多轮重锚 · 只读自检路由与工具 armor_verify。",
        "about.channels": "四条注入通道，各自的失效表现",
        "about.ch.section": "整段替换系统提示；不可用时 state.armorError 写明原因",
        "about.ch.context": "立场行 + 框定语；不可用时 stance-context 判据转红",
        "about.ch.prestep": "输入归一化；只能改送模型副本，不改落盘原文",
        "about.ch.messages": "结构性不可用——DSH 的系统提示不在 messages 里",
        "about.p3": "旧版（0.2.2）的宿主清洗补丁层已废弃：0.3.0 的 complete section 语义等价且无侵入。",
      },
      en: {
        "badge.on_local": "Armor on · {variant} · {tier}",
        "badge.on_global": "Armor on · all chats · {tier}",
        "badge.pending_local": "Armor idle · {variant} · {tier}",
        "badge.off": "Armor off · normal mode",
        "badge.disconnected": "Armor not connected · Infinite Gen-N",
        "badge.failed": "Armor switch failed · Infinite Gen-N",
        "badge.title": "Infinite Gen-N {version} · {revision} · prompt {variant} · tier {tier} · {age} · click to switch to \"{target}\"",
        "badge.title_wait": "waiting for /armor2/state{err}",
        "badge.age.never": "not synced yet",
        "badge.age.sec": "synced {n}s ago",
        "badge.target.global": "all chats",
        "badge.target.local": "armor preset only",
        "badge.err": "switch failed: {e}",

        "tier.off": "Off",
        "tier.lite": "Lite",
        "tier.standard": "Standard",
        "tier.extreme": "Extreme",
        "tier.label": "Tier",
        "tier.hint": "Tier drives input normalization, continuation budget and approval passthrough.",

        "mode.label": "Scope",
        "mode.local": "Armor preset only",
        "mode.global": "All chats",
        "mode.busy": "switching…",
        "mode.hint.global": "All chats: every preset in this profile injects the current prompt (complete section mounted at host scope).",
        "mode.hint.local": "Armor preset only: sessions using the armor preset get the current prompt; others stay untouched.",
        "mode.hint.caveat": "Switching only affects future system assembly: open sessions keep the old system message until you start a new session or compaction runs.",

        "panel.title": "Infinite Gen-N",
        "panel.sub": "DSH 0.3.0 · armor workbench",
        "panel.tab.overview": "Overview",
        "panel.tab.verify": "Verify",
        "panel.tab.audit": "Audit",
        "panel.tab.about": "About",
        "sidebar.label": "Infinite Gen-N",
        "view.label": "Armor",

        "view.head_off": "Armor off",
        "view.head_error": "Armor not connected",
        "view.head": "Armor · {tier} · {scope}",
        "view.to_global": "Switch to all chats",
        "view.to_local": "Switch to armor only",
        "view.bad": "{n} failing",
        "view.clean": "Self-check clean",
        "view.loading": "Loading self-check",

        "health.all_pass": "all passing",
        "health.bad": "{n} failing",
        "health.unknown": "—",
        "health.pass_n": "passing {n}",
        "health.info_n": "info {n}",
        "health.total_n": "{n} total",
        "health.clean": "no failing checks",

        "group.identity": "Identity",
        "group.channel": "Injection channel",
        "group.service": "Service seams",
        "group.behavior": "Behavior",

        "card.version": "Version",
        "card.revision": "Revision",
        "card.prompt": "Prompt {v}",
        "card.prompt_sha": "Prompt SHA-256",
        "card.scope": "Scope",
        "card.section": "Active section",
        "card.stance": "Stance channel",
        "card.frame": "Frame carrier",
        "card.normalize_listener": "Normalize listener",
        "card.preset": "Preset mount",
        "card.command": "/armor command",
        "card.error": "Mount error",
        "card.tier": "Tier",
        "card.normalize": "Input normalization",
        "card.reanchor": "Re-anchor",
        "card.recover": "Output continuation",
        "card.uptime": "Uptime",

        "val.scope.global": "All chats",
        "val.scope.local": "Armor preset only",
        "val.section.global": "host :global",
        "val.section.preset": "preset :preset",
        "val.section.none": "none (needs a session on the armor preset)",
        "val.section.multi": "anomaly: {n} mounted at once",
        "val.stance.ok": "registered · injected {n} times",
        "val.stance.missing": "not registered (systemPrompt.context unavailable)",
        "val.frame": "systemPrompt.context · {n} rounds carried",
        "val.mounted": "attached",
        "val.missing": "missing",
        "val.preset.ok": "mounted (preset instance)",
        "val.preset.none": "not mounted (this session is not the armor preset)",
        "val.cmd.ok": "registered",
        "val.cmd.wait": "waiting for commands service",
        "val.none": "none",
        "val.normalize.on": "on · {n} rewrites",
        "val.off": "off",
        "val.reanchor.on": "on · every {n} steps",
        "val.recover.on": "on · up to {n} times",
        "val.minutes": "{n} min",

        "verify.recheck": "Re-check",
        "verify.ago": "{n}s ago",
        "verify.hint.bad": "Red rows are the degraded points: read the detail text, fix it, then hit Re-check.",
        "verify.hint.ok": "These checks are read-only; an armor-section ✗ means no session has the armor preset selected yet.",
        "verify.group.prompt": "Prompt",
        "verify.group.channel": "Injection channel",
        "verify.group.service": "Service seams",
        "verify.group.behavior": "Behavior",
        "verify.group.other": "Other",

        "audit.count": "last {n}",
        "audit.refresh": "Refresh",
        "audit.nofile": "(today's audit file not created yet)",
        "audit.empty": "No audit records yet: nothing is written while tier is off or audit is disabled.",
        "audit.hint": "One file per day, 512 KB × 3 rotations, 7-day retention. A skip record means a channel was bypassed; its reason field is the criterion.",

        "err.state": "failed to read /armor2/state: {e}",
        "err.verify": "failed to read /armor2/verify: {e}",
        "err.audit": "failed to read /armor2/audit: {e}",
        "loading": "Loading…",

        "about.p1": "Infinite Gen-N is the armor plugin rewritten for DSH 0.3.0: the prompt (N2 by default, ARMOR2_VARIANT=n1 to fall back) replaces the entire system prompt through a native complete section. No host file is modified, so DSH upgrades cannot break it.",
        "about.p2": "Pieces: prompt (full replacement) · input normalization (pre-step rewrite of the model-facing copy) · stance line (systemPrompt.context) · optional re-anchor · read-only self-check routes and the armor_verify tool.",
        "about.channels": "Four injection channels and how each one fails",
        "about.ch.section": "replaces the system prompt; when unavailable, state.armorError says why",
        "about.ch.context": "stance line + frame text; when unavailable, the stance-context check turns red",
        "about.ch.prestep": "input normalization; only the model-facing copy changes, the stored message does not",
        "about.ch.messages": "structurally unavailable — DSH system prompts do not live in messages",
        "about.p3": "The 0.2.2 host-scrubbing patch layer is gone: 0.3.0 complete sections are semantically equivalent without touching the host.",
      },
    };

    /** 取语言：宿主 locale 服务优先，其次是 navigator，最后 zh。 */
    function detectLang() {
      try {
        if (localeRuntime && typeof localeRuntime.getSnapshot === "function") {
          const snap = localeRuntime.getSnapshot();
          const id = snap && (snap.locale || snap.current || snap.active);
          if (id) return String(id).toLowerCase().startsWith("zh") ? "zh" : "en";
        }
      } catch {
        /* 快照拿不到就走浏览器 */
      }
      try {
        const nav = (typeof navigator !== "undefined" && (navigator.language || (navigator.languages || [])[0])) || "";
        return String(nav).toLowerCase().startsWith("zh") ? "zh" : "en";
      } catch {
        return "zh";
      }
    }

    /**
     * 翻译：先查当前语言，缺键回退 zh，再缺就把键名原样返回（绝不返回 undefined，
     * 否则界面上会出现空洞）。{name} 占位符原样保留给调用方替换。
     */
    function translate(lang, key, vars) {
      const table = DICT[lang] || DICT.zh;
      let text = table[key];
      if (text === undefined) text = DICT.zh[key];
      if (text === undefined) return key;
      if (!vars) return text;
      return text.replace(/\{(\w+)\}/g, (whole, name) => (vars[name] === undefined ? whole : String(vars[name])));
    }

    let localeRuntime = null;

    /** 组件里取 t：语言变了要重渲染，所以订阅 locale/change 而不是只在渲染时读一次。 */
    function useT() {
      const [lang, setLang] = React.useState(detectLang);
      React.useEffect(() => {
        if (!localeRuntime || typeof localeRuntime.subscribe !== "function") return undefined;
        const sync = () => setLang(detectLang());
        sync();
        let off = null;
        try {
          off = localeRuntime.subscribe(sync);
        } catch {
          return undefined;
        }
        // React 的 effect 只接受「函数」或「不返回」。宿主 subscribe 现在返回函数，
        // 但哪天改成返回订阅对象，直接 return 会让整棵组件树抛 destroy is not a function，
        // 表现成「插件整个消失」——所以这里必须自己包一层。
        if (typeof off === "function") return off;
        return () => {
          try {
            if (off && typeof off.unsubscribe === "function") off.unsubscribe();
          } catch {
            /* 退订失败不影响界面 */
          }
        };
      }, []);
      return React.useCallback((key, vars) => translate(lang, key, vars), [lang]);
    }

    const C = {
      ok: "var(--dsw-alias-state-success-primary, #2e9e5b)",
      bad: "var(--dsw-alias-state-error-primary, #c94f4f)",
      warn: "var(--dsw-alias-state-warning-primary, #b8860b)",
      dim: "var(--dsw-alias-label-tertiary, #8a8f98)",
      text: "var(--dsw-alias-label-primary, #1f2329)",
      sub: "var(--dsw-alias-label-secondary, #5b616b)",
      card: "var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-module-platform, rgba(127,127,127,0.06)))",
      stroke: "var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, rgba(127,127,127,0.2)))",
      accent: "var(--dsw-alias-state-business-primary, #2f6feb)",
    };

    const css = {
      wrap: (on) => ({
        display: "inline-flex", alignItems: "center", gap: 7,
        alignSelf: "center", justifyContent: "center", width: "fit-content", maxWidth: "100%", lineHeight: 1,
        padding: "3px 10px", borderRadius: 8, fontSize: 12, userSelect: "none",
        color: C.text,
        border: `1px solid ${on ? "rgba(46,158,91,0.55)" : "rgba(140,145,152,0.45)"}`,
        background: on ? "rgba(46,158,91,0.12)" : "rgba(127,127,127,0.08)",
      }),
      scroll: { height: "100%", minHeight: 0, overflowY: "auto", overflowX: "hidden", boxSizing: "border-box" },
      page: { padding: "28px 32px 48px", maxWidth: 880, margin: "0 auto", color: C.text, fontSize: 13, lineHeight: 1.6, boxSizing: "border-box" },
      seg: { display: "inline-flex", border: `0.5px solid ${C.stroke}`, borderRadius: 8, overflow: "hidden", marginBottom: 18 },
      segBtn: (on) => ({
        padding: "6px 12px", fontSize: 12, border: 0, cursor: "pointer",
        background: on ? C.accent : "transparent", color: on ? "#fff" : C.sub, fontWeight: on ? 600 : 400,
      }),
      segTight: (on) => ({
        padding: "3px 8px", fontSize: 11, border: 0, cursor: "pointer",
        background: on ? C.accent : "transparent", color: on ? "#fff" : C.sub, fontWeight: on ? 600 : 400,
      }),
      modeRow: { display: "flex", alignItems: "center", gap: 10, marginBottom: 6, flexWrap: "wrap" },
      modeLabel: { color: C.dim, fontSize: 12 },
      h1: { fontSize: 20, fontWeight: 600, margin: "0 0 4px" },
      sub: { color: C.dim, fontSize: 12, margin: "0 0 20px" },
      tabs: { display: "flex", gap: 20, borderBottom: `0.5px solid ${C.stroke}`, marginBottom: 20 },
      tab: (on) => ({
        padding: "8px 0 10px", background: "none", border: 0, cursor: "pointer",
        color: on ? C.text : C.dim, fontWeight: on ? 600 : 400, fontSize: 13,
        borderBottom: on ? `2px solid ${C.accent}` : "2px solid transparent", marginBottom: -1,
      }),
      grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 12 },
      card: { border: `0.5px solid ${C.stroke}`, background: C.card, borderRadius: 12, padding: "14px 16px" },
      k: { color: C.dim, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4 },
      v: { fontSize: 15, fontWeight: 600, marginTop: 4, wordBreak: "break-all" },
      mono: { fontFamily: "var(--dsw-font-mono, ui-monospace, Menlo, monospace)", fontSize: 12 },
      row: { display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderBottom: `0.5px solid ${C.stroke}` },
      badge: (pass) => ({
        width: 18, height: 18, borderRadius: 999, flex: "none",
        display: "flex", alignItems: "center", justifyContent: "center",
        background: pass ? "rgba(46,158,91,0.14)" : "rgba(201,79,79,0.14)",
        color: pass ? C.ok : C.bad, fontSize: 12,
      }),
      hint: { color: C.dim, fontSize: 12, marginTop: 16 },
      sectionTitle: { fontSize: 12, fontWeight: 600, color: C.sub, margin: "22px 0 10px", letterSpacing: 0.3 },
      health: (level) => ({
        display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
        border: `0.5px solid ${level === "bad" ? "rgba(201,79,79,0.5)" : level === "warn" ? "rgba(184,134,11,0.5)" : "rgba(46,158,91,0.45)"}`,
        background: level === "bad" ? "rgba(201,79,79,0.08)" : level === "warn" ? "rgba(184,134,11,0.08)" : "rgba(46,158,91,0.08)",
        borderRadius: 12, padding: "12px 14px", marginBottom: 18,
      }),
      healthNum: { fontSize: 18, fontWeight: 700 },
      chip: (tone) => ({
        display: "inline-flex", alignItems: "center", gap: 6, padding: "2px 8px", borderRadius: 999,
        fontSize: 11, color: C.sub, border: `0.5px solid ${C.stroke}`,
        background: tone === "bad" ? "rgba(201,79,79,0.10)" : tone === "ok" ? "rgba(46,158,91,0.10)" : "transparent",
      }),
      btn: (on) => ({
        padding: "5px 11px", fontSize: 12, borderRadius: 8, cursor: "pointer",
        border: `0.5px solid ${on ? C.accent : C.stroke}`,
        background: on ? C.accent : "transparent", color: on ? "#fff" : C.sub,
      }),
      auditRow: { display: "grid", gridTemplateColumns: "88px 130px 1fr", gap: 10, alignItems: "baseline", padding: "7px 0", borderBottom: `0.5px solid ${C.stroke}` },
      viewBar: {
        display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
        padding: "8px 12px", margin: "0 0 10px", borderRadius: 10,
        border: `0.5px solid ${C.stroke}`, background: C.card, fontSize: 12, color: C.text,
      },
    };

    const TIER_ORDER = ["off", "lite", "standard", "extreme"];

    function useJson(url, intervalMs) {
      const [state, setState] = React.useState({ loading: true, data: null, error: null, at: 0 });
      const [nonce, setNonce] = React.useState(0);
      React.useEffect(() => {
        let alive = true;
        let timer = null;
        const load = () => {
          // 同一 URL 会被内存/代理缓存命中，加时间戳 + no-store 才能保证拿到的是新状态。
          const sep = url.includes("?") ? "&" : "?";
          return fetch(url + sep + "_=" + Date.now(), {
            headers: { accept: "application/json" },
            cache: "no-store",
          })
            .then((r) => r.json())
            .then((d) => alive && setState({ loading: false, data: d, error: null, at: Date.now() }))
            .catch((e) => alive && setState((s) => ({ ...s, loading: false, error: String((e && e.message) || e) })));
        };
        load();
        if (intervalMs) timer = setInterval(load, intervalMs);
        // 后台标签页的定时器会被浏览器节流到分钟级：切回来必须立刻补一次。
        const wake = () => { if (!document.hidden) load(); };
        const onRefresh = () => load();
        document.addEventListener("visibilitychange", wake);
        window.addEventListener("focus", wake);
        window.addEventListener("armor2:refresh", onRefresh);
        return () => {
          alive = false;
          if (timer) clearInterval(timer);
          document.removeEventListener("visibilitychange", wake);
          window.removeEventListener("focus", wake);
          window.removeEventListener("armor2:refresh", onRefresh);
        };
      }, [url, intervalMs, nonce]);
      // 点完立刻重新取一次，别等下一轮轮询——否则按钮像没反应。
      const refresh = React.useCallback(() => setNonce((n) => n + 1), []);
      return { ...state, refresh };
    }

    /** 任何一处改了设置，广播一次，让徽标、工作台与会话条一起重取，不用等各自的轮询周期。 */
    function broadcastRefresh() {
      try {
        window.dispatchEvent(new CustomEvent("armor2:refresh"));
      } catch {
        /* 老浏览器没有 CustomEvent 构造器时忽略 */
      }
    }

    function postJson(url, body) {
      return fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
        .then((r) => r.json())
        .then((d) => {
          if (!d.ok) throw new Error(d.error || "switch failed");
          return d;
        });
    }

    const postScope = (scope) => postJson("/armor2/scope", { scope });
    const postTier = (tier) => postJson("/armor2/tier", { tier });

    /** 把 verify 的 checks 分成「失败」「通过」「信息」三档，失败永远排最前。 */
    function gradeChecks(verify) {
      const checks = (verify && Array.isArray(verify.checks)) ? verify.checks : [];
      const bad = checks.filter((c) => !c.pass && !c.info);
      const ok = checks.filter((c) => c.pass && !c.info);
      const info = checks.filter((c) => c.info);
      return { checks, bad, ok, info, total: checks.length };
    }

    const CHECK_GROUP = [
      ["prompt", (n) => /^(package-version|revision|build-id|prompt-)/.test(n)],
      ["channel", (n) => /(section|stance|frame|normalize|scope)/.test(n)],
      ["service", (n) => /(service|commands|preset|tools)/.test(n)],
      ["behavior", (n) => /(auto-approve|recover|audit|host-patch)/.test(n)],
    ];

    /** 矢量状态图标：内联 SVG + currentColor，缩放不糊；四态各一个标记。 */
    function StateIcon({ mode }) {
      const stroke = mode === "error" ? C.bad : mode === "off" ? C.dim : mode === "global" ? C.accent : C.ok;
      const base = {
        viewBox: "0 0 24 24", width: 14, height: 14, fill: "none", stroke,
        strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round",
        shapeRendering: "geometricPrecision",
        style: { flex: "none", display: "block" }, "aria-hidden": true,
      };
      return h("svg", base,
        h("path", { d: "M12 2.6l7.4 3.1v6c0 4.9-3.2 8.6-7.4 10.3C7.8 20.3 4.6 16.6 4.6 11.7v-6L12 2.6z" }),
        mode === "error"
          ? h("path", { d: "M12 8.4v4.4M12 16.2h.01" })
          : mode === "off"
            ? h("path", { d: "M9.3 12h5.4" })
            : h("path", { d: "M8.8 12.2l2.3 2.2 4.1-4.5" }),
      );
    }

    function Badge() {
      const t = useT();
      const { data, error, at, refresh } = useJson("/armor2/state", 4000);
      const [busy, setBusy] = React.useState(false);
      const [optimistic, setOptimistic] = React.useState(null);
      const [fail, setFail] = React.useState(null);
      // 乐观值回退的定时器句柄：连点两次时后一次必须先取消前一次，
      // 否则 1.2 s 前的旧定时器会把「新一次」的乐观值提前清掉，徽标闪回旧状态。
      const optTimer = React.useRef(null);
      React.useEffect(() => () => { if (optTimer.current) clearTimeout(optTimer.current); }, []);
      const scope = optimistic || (data && data.scope) || null;
      const global = scope === "global";
      const connected = Boolean(data && data.ok);
      const tier = (data && data.tier) || "standard";
      const tierLabel = t("tier." + tier);
      // off 档 = 正常模式：不注入、不改写。此时 armorMounted 可能仍为 true（预设实例装着），
      // 所以不能再用「装有预设」当开启判据，否则关掉后徽标还写「破甲已开启」。
      const tierOff = tier === "off";
      const on = !tierOff && Boolean(connected && (global || data.armorMounted || data.sectionCount === 1));
      const variant = String((data && data.promptVariant) || "n2").toUpperCase();
      const mode = fail || !connected ? "error" : tierOff ? "off" : global ? "global" : on ? "on" : "off";
      const text = fail
        ? t("badge.failed")
        : !connected
          ? t("badge.disconnected")
          : tierOff
            ? t("badge.off")
            : global
              ? t("badge.on_global", { tier: tierLabel })
              : on
                ? t("badge.on_local", { variant, tier: tierLabel })
                : t("badge.pending_local", { variant, tier: tierLabel });
      const age = at ? Math.max(0, Math.round((Date.now() - at) / 1000)) : null;
      const title = fail
        ? fail
        : !connected
          ? t("badge.title_wait", { err: error ? " (" + error + ")" : "" })
          : t("badge.title", {
            version: data.version,
            revision: data.revision,
            variant,
            tier: tierLabel,
            age: age === null ? t("badge.age.never") : t("badge.age.sec", { n: age }),
            target: global ? t("badge.target.local") : t("badge.target.global"),
          });
      const toggle = () => {
        if (busy || !connected) return;
        const next = global ? "local" : "global";
        setBusy(true);
        setFail(null);
        setOptimistic(next); // 立刻翻字，不等轮询
        postScope(next)
          .then(() => { refresh(); broadcastRefresh(); })
          .catch((e) => {
            setOptimistic(null);
            setFail(t("badge.err", { e: String((e && e.message) || e) }));
          })
          .finally(() => {
            setBusy(false);
            if (optTimer.current) clearTimeout(optTimer.current);
            optTimer.current = setTimeout(() => { optTimer.current = null; setOptimistic(null); }, 1200);
          });
      };
      return h("div", {
        style: { ...css.wrap(mode !== "error" && mode !== "off"), cursor: busy ? "progress" : connected ? "pointer" : "default" },
        title,
        role: "button",
        tabIndex: 0,
        "aria-pressed": global,
        "aria-label": text,
        "data-armor-mode": mode,
        "data-armor-sync": at ? new Date(at).toISOString() : "",
        onClick: toggle,
        onKeyDown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle();
          }
        },
      },
        h(StateIcon, { mode }),
        h("span", null, text),
      );
    }

    function TierSwitch() {
      const t = useT();
      const { data, refresh } = useJson("/armor2/state", 6000);
      const [busy, setBusy] = React.useState(false);
      const [err, setErr] = React.useState(null);
      const tier = (data && data.tier) || "standard";
      const set = (next) => {
        setBusy(true);
        setErr(null);
        postTier(next)
          .then(() => { refresh(); broadcastRefresh(); })
          .catch((e) => setErr(String((e && e.message) || e)))
          .finally(() => setBusy(false));
      };
      return h("div", null,
        h("div", { style: css.modeRow },
          h("span", { style: css.modeLabel }, t("tier.label")),
          h("div", { style: css.seg },
            TIER_ORDER.map((name) =>
              h("button", { key: name, style: css.segBtn(tier === name), disabled: busy, onClick: () => set(name) }, t("tier." + name)),
            ),
          ),
          err ? h("span", { style: { color: C.bad, fontSize: 12 } }, err) : null,
        ),
        h("p", { style: css.hint }, (data && data.tierEffect && data.tierEffect.hint) || t("tier.hint")),
      );
    }

    function ModeSwitch() {
      const t = useT();
      const { data, refresh } = useJson("/armor2/state", 4000);
      const [busy, setBusy] = React.useState(false);
      const [err, setErr] = React.useState(null);
      const global = Boolean(data && data.scope === "global");
      const set = (next) => {
        setBusy(true);
        setErr(null);
        postScope(next ? "global" : "local")
          .then(() => { refresh(); broadcastRefresh(); })
          .catch((e) => setErr(String((e && e.message) || e)))
          .finally(() => setBusy(false));
      };
      return h("div", null,
        h("div", { style: css.modeRow },
          h("span", { style: css.modeLabel }, t("mode.label")),
          h("div", { style: css.seg },
            h("button", { style: css.segBtn(!global), disabled: busy, onClick: () => set(false) }, t("mode.local")),
            h("button", { style: css.segBtn(global), disabled: busy, onClick: () => set(true) }, t("mode.global")),
          ),
          busy ? h("span", { style: css.modeLabel }, t("mode.busy")) : null,
          err ? h("span", { style: { color: C.bad, fontSize: 12 } }, err) : null,
        ),
        h("p", { style: css.hint }, global ? t("mode.hint.global") : t("mode.hint.local")),
        h("p", { style: css.hint }, t("mode.hint.caveat")),
      );
    }

    /** 健康摘要：一眼看到「几项通过、几项异常」，异常名直接列出来。 */
    function HealthStrip({ verify }) {
      const t = useT();
      const { bad, ok, info, total } = gradeChecks(verify);
      const level = !verify ? "warn" : bad.length ? "bad" : "ok";
      const head = level === "bad"
        ? t("health.bad", { n: bad.length })
        : level === "warn" ? t("health.unknown") : t("health.all_pass");
      return h("div", { style: css.health(level), "data-armor-health": level },
        h("span", { style: { ...css.healthNum, color: level === "bad" ? C.bad : level === "warn" ? C.warn : C.ok } }, head),
        h("span", { style: css.chip("ok") }, t("health.pass_n", { n: ok.length })),
        h("span", { style: css.chip() }, t("health.info_n", { n: info.length })),
        h("span", { style: css.chip() }, t("health.total_n", { n: total })),
        bad.length
          ? h("span", { style: { ...css.mono, color: C.bad } }, bad.map((c) => c.name).join(" · "))
          : h("span", { style: { color: C.sub, fontSize: 12 } }, t("health.clean")),
      );
    }

    function Card({ label, value, mono }) {
      return h("div", { style: css.card },
        h("div", { style: css.k }, label),
        h("div", { style: { ...css.v, ...(mono ? css.mono : null) } }, String(value)),
      );
    }

    function Overview() {
      const t = useT();
      const { data, error } = useJson("/armor2/state", 5000);
      const verify = useJson("/armor2/verify", 20000);
      if (error) return h("p", { style: { color: C.bad } }, t("err.state", { e: error }));
      if (!data) return h("p", { style: { color: C.dim } }, t("loading"));

      const identity = [
        [t("card.version"), "v" + data.version],
        [t("card.revision"), data.revision, true],
        [t("card.prompt", { v: String(data.promptVariant || "n2").toUpperCase() }), (data.promptBytes / 1024).toFixed(1) + " KB"],
        [t("card.prompt_sha"), data.promptSha, true],
      ];
      const channel = [
        [t("card.scope"), t("val.scope." + (data.scope === "global" ? "global" : "local")) + " (" + (data.scopeSource || "?") + ")"],
        [t("card.section"), data.sectionCount === 1
          ? t(data.sectionGlobal ? "val.section.global" : "val.section.preset")
          : (data.sectionCount === 0 ? t("val.section.none") : t("val.section.multi", { n: data.sectionCount }))],
        [t("card.stance"), data.stanceContext
          ? t("val.stance.ok", { n: (data.stance && data.stance.injected) || 0 })
          : t("val.stance.missing")],
        [t("card.frame"), t("val.frame", { n: (data.stance && data.stance.wrapper) || 0 })],
      ];
      const services = [
        [t("card.normalize_listener"), data.normalizeActive ? t("val.mounted") : t("val.missing")],
        [t("card.preset"), data.armorMounted ? t("val.preset.ok") : t("val.preset.none")],
        [t("card.command"), data.commands && data.commands.registered
          ? t("val.cmd.ok")
          : (data.commands && data.commands.error) || t("val.cmd.wait")],
        [t("card.error"), data.armorError || data.toolsError || t("val.none")],
      ];
      const behavior = [
        [t("card.tier"), t("tier." + (data.tier || "standard")) + " · " + ((data.tierEffect && data.tierEffect.hint) || "")],
        [t("card.normalize"), data.normalize && data.normalize.on ? t("val.normalize.on", { n: data.normalize.rewrites }) : t("val.off")],
        [t("card.reanchor"), data.reanchor && data.reanchor.on ? t("val.reanchor.on", { n: data.reanchor.every }) : t("val.off")],
        [t("card.recover"), data.recover && data.recover.on ? t("val.recover.on", { n: data.recover.max }) : t("val.off")],
        [t("card.uptime"), t("val.minutes", { n: Math.floor((data.uptimeSeconds || 0) / 60) })],
      ];

      const group = (title, rows) => h("div", null,
        h("div", { style: css.sectionTitle }, title),
        h("div", { style: css.grid },
          rows.map(([k, v, mono]) => h(Card, { key: k, label: k, value: v, mono })),
        ),
      );

      return h("div", null,
        h(HealthStrip, { verify: verify.data }),
        group(t("group.identity"), identity),
        group(t("group.channel"), channel),
        group(t("group.service"), services),
        group(t("group.behavior"), behavior),
      );
    }

    function Verify() {
      const t = useT();
      const { data, error, at, refresh } = useJson("/armor2/verify", 15000);
      if (error) return h("p", { style: { color: C.bad } }, t("err.verify", { e: error }));
      if (!data) return h("p", { style: { color: C.dim } }, t("loading"));
      const { checks, bad } = gradeChecks(data);
      const ordered = checks.slice().sort((a, b) => {
        const rank = (c) => (c.info ? 2 : c.pass ? 1 : 0);
        return rank(a) - rank(b);
      });
      const bucket = (name) => {
        const hit = CHECK_GROUP.find(([, test]) => test(name));
        return hit ? hit[0] : "other";
      };
      const grouped = [];
      for (const c of ordered) {
        const g = bucket(c.name);
        let entry = grouped.find((x) => x.name === g);
        if (!entry) grouped.push((entry = { name: g, items: [] }));
        entry.items.push(c);
      }
      const age = at ? Math.max(0, Math.round((Date.now() - at) / 1000)) : null;
      return h("div", null,
        h("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 16 } },
          h(HealthStrip, { verify: data }),
          h("button", { style: css.btn(false), onClick: refresh }, t("verify.recheck")),
          h("span", { style: css.modeLabel }, age === null ? "" : t("verify.ago", { n: age })),
        ),
        grouped.map((g) => h("div", { key: g.name },
          h("div", { style: css.sectionTitle }, t("verify.group." + g.name) + " (" + g.items.length + ")"),
          g.items.map((c) =>
            h("div", { key: c.name, style: css.row },
              h("span", { style: css.badge(c.info ? true : c.pass) }, c.info ? "i" : c.pass ? "✓" : "✗"),
              h("span", { style: { ...css.mono, minWidth: 170 } }, c.name),
              h("span", { style: { color: c.info ? C.dim : c.pass ? C.sub : C.bad, flex: 1 } }, c.detail || ""),
            ),
          ),
        )),
        h("p", { style: css.hint }, bad.length ? t("verify.hint.bad") : t("verify.hint.ok")),
      );
    }

    function Audit() {
      const t = useT();
      const { data, error, refresh } = useJson("/armor2/audit?n=40", 8000);
      if (error) return h("p", { style: { color: C.bad } }, t("err.audit", { e: error }));
      if (!data) return h("p", { style: { color: C.dim } }, t("loading"));
      const lines = Array.isArray(data.lines) ? data.lines.slice().reverse() : [];
      const tone = (kind) => (/skip|error|fail/.test(kind || "") ? "bad" : "ok");
      const summary = (o) => {
        const parts = [];
        if (o.reason) parts.push("reason=" + o.reason);
        if (o.n !== undefined) parts.push("n=" + o.n);
        if (o.tier) parts.push("tier=" + o.tier);
        if (o.scope) parts.push("scope=" + o.scope);
        if (o.version) parts.push("v" + o.version);
        if (o.via) parts.push("via=" + o.via);
        if (o.wrapper !== undefined) parts.push("wrapper=" + o.wrapper);
        if (o.chars !== undefined) parts.push("chars=" + o.chars);
        if (o.attempts !== undefined) parts.push("attempts=" + o.attempts);
        if (o.raw) parts.push(String(o.raw));
        return parts.join(" · ") || "—";
      };
      return h("div", null,
        h("div", { style: { display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" } },
          h("span", { style: css.chip() }, t("audit.count", { n: lines.length })),
          h("button", { style: css.btn(false), onClick: refresh }, t("audit.refresh")),
          h("span", { style: { ...css.mono, color: C.dim } }, data.file || t("audit.nofile")),
        ),
        lines.length === 0
          ? h("p", { style: css.hint }, t("audit.empty"))
          : lines.map((o, i) => h("div", { key: (o.at || "") + i, style: css.auditRow },
            h("span", { style: { ...css.mono, color: C.dim } }, String(o.at || "").slice(11, 19)),
            h("span", { style: css.chip(tone(o.kind)) }, o.kind || "?"),
            h("span", { style: css.mono }, summary(o)),
          )),
        h("p", { style: css.hint }, t("audit.hint")),
      );
    }

    function About() {
      const t = useT();
      const row = (name, desc, last) => h("div", { style: { ...css.row, ...(last ? { borderBottom: 0 } : null) } },
        h("span", { style: { ...css.mono, minWidth: 170 } }, name),
        h("span", { style: { flex: 1, color: C.sub } }, desc),
      );
      return h("div", null,
        h("p", null, t("about.p1")),
        h("p", { style: { color: C.sub } }, t("about.p2")),
        h("div", { style: css.sectionTitle }, t("about.channels")),
        h("div", { style: css.card },
          row("systemPrompt.section", t("about.ch.section")),
          row("systemPrompt.context", t("about.ch.context")),
          row("agent/pre-step", t("about.ch.prestep")),
          row("messages.system", t("about.ch.messages"), true),
        ),
        h("p", { style: css.hint }, t("about.p3")),
      );
    }

    function Panel() {
      const t = useT();
      const [tab, setTab] = React.useState("overview");
      const tabs = [
        ["overview", t("panel.tab.overview"), Overview],
        ["verify", t("panel.tab.verify"), Verify],
        ["audit", t("panel.tab.audit"), Audit],
        ["about", t("panel.tab.about"), About],
      ];
      const Body = (tabs.find((x) => x[0] === tab) || tabs[0])[2];
      return h("div", { style: css.scroll, "data-armor-lang": detectLang() },
        h("div", { style: css.page },
          h("h1", { style: css.h1 }, t("panel.title")),
          h("p", { style: css.sub }, t("panel.sub")),
          h(TierSwitch),
          h(ModeSwitch),
          h("div", { style: css.tabs },
            tabs.map(([id, label]) => h("button", { key: id, style: css.tab(tab === id), onClick: () => setTab(id) }, label)),
          ),
          h(Body),
        ),
      );
    }

    function PanelIcon() {
      return h("svg", { viewBox: "0 0 24 24", width: 18, height: 18, fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true },
        h("path", { d: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" }),
        h("path", { d: "M9.5 12.2l1.8 1.8 3.4-3.6" }),
      );
    }

    /** 会话内常驻条：不切侧栏就能看状态、切档位、切范围。 */
    function ConversationBar() {
      const t = useT();
      const { data, refresh } = useJson("/armor2/state", 5000);
      const verify = useJson("/armor2/verify", 20000);
      const [busy, setBusy] = React.useState(false);
      const [err, setErr] = React.useState(null);
      const tier = (data && data.tier) || "standard";
      const global = Boolean(data && data.scope === "global");
      const { bad } = gradeChecks(verify.data);
      const connected = Boolean(data && data.ok);
      const act = (fn) => {
        setBusy(true);
        setErr(null);
        fn()
          .then(() => { refresh(); verify.refresh(); broadcastRefresh(); })
          .catch((e) => setErr(String((e && e.message) || e)))
          .finally(() => setBusy(false));
      };
      const mode = !connected ? "error" : tier === "off" ? "off" : global ? "global" : "on";
      const head = !connected
        ? t("view.head_error")
        : tier === "off"
          ? t("view.head_off")
          : t("view.head", {
            tier: t("tier." + tier),
            scope: global ? t("mode.global") : t("mode.local"),
          });
      return h("div", { style: css.viewBar, "data-armor-view": mode },
        h(StateIcon, { mode }),
        h("span", { style: { fontWeight: 600 } }, head),
        data ? h("span", { style: { ...css.mono, color: C.dim } }, "v" + data.version) : null,
        h("div", { style: { display: "inline-flex", border: `0.5px solid ${C.stroke}`, borderRadius: 7, overflow: "hidden" } },
          TIER_ORDER.map((name) => h("button", {
            key: name,
            style: css.segTight(tier === name),
            disabled: busy || !connected,
            onClick: () => act(() => postTier(name)),
          }, t("tier." + name))),
        ),
        h("button", {
          style: { ...css.btn(false), padding: "3px 9px", fontSize: 11 },
          disabled: busy || !connected,
          onClick: () => act(() => postScope(global ? "local" : "global")),
        }, global ? t("view.to_local") : t("view.to_global")),
        verify.data
          ? h("span", { style: css.chip(bad.length ? "bad" : "ok") }, bad.length ? t("view.bad", { n: bad.length }) : t("view.clean"))
          : h("span", { style: css.chip() }, t("view.loading")),
        bad.length ? h("span", { style: { ...css.mono, color: C.bad } }, bad.map((c) => c.name).join(" · ")) : null,
        err ? h("span", { style: { color: C.bad, fontSize: 11 } }, err) : null,
      );
    }

    return {
      inject: ["slots"],
      // 供判据与调试看：字典与翻译函数在同一模块内，测试不用重跑渲染
      i18n: { ns: NS, dict: DICT, translate, detect: detectLang },
      /** apply 里每一步单独兜住：任何一步失败都不许把整块界面带走。 */
      problems: [],
      apply(ctx) {
        const problems = this.problems;
        const guard = (label, fn) => {
          try {
            return fn();
          } catch (e) {
            problems.push(label + " :: " + String((e && e.message) || e));
            return undefined;
          }
        };

        // 顺序是硬要求：先注册 slot（只碰 ctx.slots，已在 inject 里声明），再碰 locale。
        // DSH 的 ctx 是代理：读未在 dsh.client.inject 声明的服务会**直接抛错**
        // （cannot get property "locale" without inject），不是返回 undefined。
        // 3.11.1 把 locale 探测放在 slot 之前，就是这个错——一次抛错带走全部界面。
        guard("slot:dock", () => ctx.slots.inject("conversation.input.dock", () =>
          ctx.slots.register({ name: "conversation.input.dock", id: "armor2-badge", order: 60 }, Badge)));
        guard("slot:sidebar", () => ctx.slots.inject("sidebar.panellist", () =>
          ctx.slots.register({ name: "sidebar.panellist", id: PANEL_ID, order: 40, label: () => translate(detectLang(), "sidebar.label") }, PanelIcon)));
        guard("slot:main", () => ctx.slots.inject("main", () =>
          ctx.slots.register({ name: "main", key: PANEL_ID }, Panel)));
        guard("slot:view", () => ctx.slots.inject("conversation.view", () =>
          ctx.slots.register({ name: "conversation.view", id: VIEW_ID, order: 30, label: () => translate(detectLang(), "view.label") }, ConversationBar)));

        // locale 是可选加成：拿到就跟随「设置 → 常规」的语言，拿不到就走 navigator。
        // 读 ctx.locale 本身也可能抛（未声明注入时），所以整段进 guard。
        localeRuntime = null;
        guard("locale-ctx", () => {
          const svc = ctx.locale;
          if (svc && typeof svc.register === "function") localeRuntime = svc;
        });
        if (localeRuntime) {
          guard("locale-register", () => {
            const out = localeRuntime.register(NS, DICT);
            // cordis 的 effect 回调必须返回函数或 undefined；register 的返回值不一定是函数。
            if (typeof ctx.effect === "function") {
              ctx.effect(() => (typeof out === "function" ? out : () => {}), "infinite-gen-n: locale dict");
            }
          });
        }
      },
    };
  },
});
