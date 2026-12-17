/* 无限N代 2.0 —— DSH 0.3.0 版 Client 半边。
 *
 * 四个界面元件：
 *  1. conversation.input.dock：徽标（破甲状态灯 + 版本号，点按切生效范围）。
 *  2. sidebar.panellist + main：工作台四页（概览 / 验证 / 审计 / 关于）。
 *  3. conversation.view：会话内常驻「破甲」条，不用切侧栏就能看状态与切档。
 *
 * 只读 + 两个写动作（切档、切范围）：数据来自 /armor2/state|verify|audit。
 * 所有取数带 `_=` 时间戳与 cache:"no-store"：宿主与代理都会缓存同 URL 的 GET。
 */
window.__ModuleLoader__.load({
  id: "@local/dsh-infinite-gen-n",
  factory: (require) => {
    const React = require("react");
    const h = React.createElement;
    const PANEL_ID = "armor2";
    const VIEW_ID = "armor2-view";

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
      dot: (on) => ({
        width: 8, height: 8, borderRadius: 999,
        background: on ? C.ok : C.dim,
        boxShadow: on ? "0 0 0 3px rgba(46,158,91,0.15)" : "none",
      }),
      scroll: { height: "100%", minHeight: 0, overflowY: "auto", overflowX: "hidden", boxSizing: "border-box" },
      page: { padding: "28px 32px 48px", maxWidth: 880, margin: "0 auto", color: C.text, fontSize: 13, lineHeight: 1.6, boxSizing: "border-box" },
      seg: { display: "inline-flex", border: `0.5px solid ${C.stroke}`, borderRadius: 8, overflow: "hidden", marginBottom: 18 },
      segBtn: (on) => ({
        padding: "6px 12px", fontSize: 12, border: 0, cursor: "pointer",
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

    const TIER_LABEL = { off: "正常", lite: "精简", standard: "标准", extreme: "极限" };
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
          if (!d.ok) throw new Error(d.error || "切换失败");
          return d;
        });
    }

    function postScope(scope) {
      return postJson("/armor2/scope", { scope });
    }

    function postTier(tier) {
      return postJson("/armor2/tier", { tier });
    }

    /** 把 verify 的 checks 分成「失败」「通过」「信息」三档，失败永远排最前。 */
    function gradeChecks(verify) {
      const checks = (verify && Array.isArray(verify.checks)) ? verify.checks : [];
      const bad = checks.filter((c) => !c.pass && !c.info);
      const ok = checks.filter((c) => c.pass && !c.info);
      const info = checks.filter((c) => c.info);
      return { checks, bad, ok, info, total: checks.length };
    }

    const CHECK_GROUP = [
      ["提示词", (n) => /^(package-version|revision|build-id|prompt-)/.test(n)],
      ["注入通道", (n) => /(section|stance|frame|normalize|scope)/.test(n)],
      ["服务接缝", (n) => /(service|commands|preset|tools)/.test(n)],
      ["行为", (n) => /(auto-approve|recover|audit|host-patch)/.test(n)],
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
      const tierLabel = TIER_LABEL[tier] || tier;
      // off 档 = 正常模式：不注入、不改写。此时 armorMounted 可能仍为 true（预设实例装着），
      // 所以不能再用「装有预设」当开启判据，否则关掉后徽标还写「破甲已开启」。
      const tierOff = tier === "off";
      const on = !tierOff && Boolean(connected && (global || data.armorMounted || data.sectionCount === 1));
      const variant = String((data && data.promptVariant) || "n2").toUpperCase();
      const mode = fail || !connected ? "error" : tierOff ? "off" : global ? "global" : on ? "on" : "off";
      const text = fail
        ? "破甲切换失败 · 无限N代"
        : !connected
          ? "破甲未连接 · 无限N代"
          : tierOff
            ? "破甲已关闭 · 正常模式"
            : global
              ? "破甲已开启 · 全部模式 · " + tierLabel
              : on
                ? "破甲已开启 · " + variant + " · " + tierLabel
                : "破甲待命 · " + variant + " · " + tierLabel;
      const age = at ? Math.max(0, Math.round((Date.now() - at) / 1000)) : null;
      const title = fail
        ? fail
        : !connected
          ? "等待 /armor2/state" + (error ? "（" + error + "）" : "")
          : "无限N代 " + data.version + " · " + data.revision
            + " · 提示词 " + variant + " · 档位 " + tierLabel
            + " · " + (age === null ? "尚未同步" : age + " 秒前同步")
            + " · 点击切换到「" + (global ? "仅破甲模式" : "所有聊天") + "」";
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
            setFail("切换失败：" + String(e && e.message || e));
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
          h("span", { style: css.modeLabel }, "档位"),
          h("div", { style: css.seg },
            TIER_ORDER.map((t) =>
              h("button", { key: t, style: css.segBtn(tier === t), disabled: busy, onClick: () => set(t) }, TIER_LABEL[t]),
            ),
          ),
          err ? h("span", { style: { color: C.bad, fontSize: 12 } }, err) : null,
        ),
        h("p", { style: css.hint }, (data && data.tierEffect && data.tierEffect.hint) || "档位决定输入归一化、续写次数与审批放行。"),
      );
    }

    function ModeSwitch() {
      const { data, refresh } = useJson("/armor2/state", 4000);
      const [busy, setBusy] = React.useState(false);
      const [err, setErr] = React.useState(null);
      const global = Boolean(data && data.scope === "global");
      const set = (next) => {
        setBusy(true);
        setErr(null);
        postScope(next ? "global" : "local")
          .then(() => { refresh(); broadcastRefresh(); })
          .catch((e) => setErr(String(e && e.message || e)))
          .finally(() => setBusy(false));
      };
      return h("div", null,
        h("div", { style: css.modeRow },
          h("span", { style: css.modeLabel }, "生效范围"),
          h("div", { style: css.seg },
            h("button", { style: css.segBtn(!global), disabled: busy, onClick: () => set(false) }, "仅破甲模式"),
            h("button", { style: css.segBtn(global), disabled: busy, onClick: () => set(true) }, "所有聊天"),
          ),
          busy ? h("span", { style: css.modeLabel }, "切换中…") : null,
          err ? h("span", { style: { color: C.bad, fontSize: 12 } }, err) : null,
        ),
        h("p", { style: css.hint }, global
          ? "所有聊天：本 profile 的全部预设都注入当前提示词（complete section 挂在宿主层）。"
          : "仅破甲模式：只有选择「破甲」预设的会话用当前提示词，其余会话保持原样。"),
        h("p", { style: css.hint }, "切换只改变后续的 system 组装：已经开着的会话仍带着旧的 system 消息，要新开会话或等 compaction 才会彻底换掉。"),
      );
    }

    /** 健康摘要：一眼看到「几项通过、几项异常」，异常名直接列出来。 */
    function HealthStrip({ verify }) {
      const { bad, ok, info, total } = gradeChecks(verify);
      const level = !verify ? "warn" : bad.length ? "bad" : "ok";
      return h("div", { style: css.health(level), "data-armor-health": level },
        h("span", { style: { ...css.healthNum, color: level === "bad" ? C.bad : level === "warn" ? C.warn : C.ok } },
          level === "bad" ? bad.length + " 异常" : level === "warn" ? "—" : "全部通过"),
        h("span", { style: css.chip("ok") }, "通过 " + ok.length),
        h("span", { style: css.chip() }, "信息 " + info.length),
        h("span", { style: css.chip() }, "共 " + total + " 项"),
        bad.length
          ? h("span", { style: { ...css.mono, color: C.bad } }, bad.map((c) => c.name).join(" · "))
          : h("span", { style: { color: C.sub, fontSize: 12 } }, "自检未发现异常"),
      );
    }

    function Card({ label, value, mono }) {
      return h("div", { style: css.card },
        h("div", { style: css.k }, label),
        h("div", { style: { ...css.v, ...(mono ? css.mono : null) } }, String(value)),
      );
    }

    function Overview() {
      const { data, error } = useJson("/armor2/state", 5000);
      const verify = useJson("/armor2/verify", 20000);
      if (error) return h("p", { style: { color: C.bad } }, "读取 /armor2/state 失败：" + error);
      if (!data) return h("p", { style: { color: C.dim } }, "读取中…");

      const identity = [
        ["版本", "v" + data.version],
        ["实现修订", data.revision, true],
        ["提示词 " + String(data.promptVariant || "n2").toUpperCase(), (data.promptBytes / 1024).toFixed(1) + " KB"],
        ["提示词 SHA-256", data.promptSha, true],
      ];
      const channel = [
        ["生效范围", (data.scope === "global" ? "所有聊天" : "仅破甲模式") + "（" + (data.scopeSource || "?") + "）"],
        ["生效 section", data.sectionCount === 1
          ? (data.sectionGlobal ? "宿主层 :global" : "预设层 :preset")
          : (data.sectionCount === 0 ? "无（仅预设模式下需选中 armor 预设）" : "异常：同时挂了 " + data.sectionCount + " 个")],
        ["立场行通道", data.stanceContext
          ? "已注册 · 注入 " + ((data.stance && data.stance.injected) || 0) + " 次"
          : "未注册（systemPrompt.context 不可用）"],
        ["框定语承载", "systemPrompt.context · 已带 " + ((data.stance && data.stance.wrapper) || 0) + " 轮"],
      ];
      const services = [
        ["归一化监听", data.normalizeActive ? "已挂载" : "缺失"],
        ["预设装载", data.armorMounted ? "已装载（预设实例）" : "未装载（本会话不是破甲预设）"],
        ["/armor 命令", data.commands && data.commands.registered
          ? "已注册"
          : (data.commands && data.commands.error) || "等待 commands 服务"],
        ["装载错误", data.armorError || data.toolsError || "无"],
      ];
      const behavior = [
        ["档位", (data.tier || "standard") + " · " + ((data.tierEffect && data.tierEffect.hint) || "")],
        ["输入归一化", data.normalize && data.normalize.on ? "开启 · 已改写 " + data.normalize.rewrites + " 次" : "关闭"],
        ["多轮重锚", data.reanchor && data.reanchor.on ? "开启 · 每 " + data.reanchor.every + " 步" : "关闭"],
        ["共享回复", data.recover && data.recover.on ? "开启 · 最多 " + data.recover.max + " 次" : "关闭"],
        ["运行时长", Math.floor((data.uptimeSeconds || 0) / 60) + " 分钟"],
      ];

      const group = (title, rows) => h("div", null,
        h("div", { style: css.sectionTitle }, title),
        h("div", { style: css.grid },
          rows.map(([k, v, mono]) => h(Card, { key: k, label: k, value: v, mono })),
        ),
      );

      return h("div", null,
        h(HealthStrip, { verify: verify.data }),
        group("身份", identity),
        group("注入通道", channel),
        group("服务接缝", services),
        group("行为", behavior),
      );
    }

    function Verify() {
      const { data, error, at, refresh } = useJson("/armor2/verify", 15000);
      if (error) return h("p", { style: { color: C.bad } }, "读取 /armor2/verify 失败：" + error);
      if (!data) return h("p", { style: { color: C.dim } }, "读取中…");
      const { checks, bad } = gradeChecks(data);
      const ordered = checks.slice().sort((a, b) => {
        const rank = (c) => (c.info ? 2 : c.pass ? 1 : 0);
        return rank(a) - rank(b);
      });
      const bucket = (name) => {
        const hit = CHECK_GROUP.find(([, test]) => test(name));
        return hit ? hit[0] : "其它";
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
          h("button", { style: css.btn(false), onClick: refresh }, "重新自检"),
          h("span", { style: css.modeLabel }, age === null ? "" : age + " 秒前"),
        ),
        grouped.map((g) => h("div", { key: g.name },
          h("div", { style: css.sectionTitle }, g.name + "（" + g.items.length + "）"),
          g.items.map((c) =>
            h("div", { key: c.name, style: css.row },
              h("span", { style: css.badge(c.info ? true : c.pass) }, c.info ? "i" : c.pass ? "✓" : "✗"),
              h("span", { style: { ...css.mono, minWidth: 170 } }, c.name),
              h("span", { style: { color: c.info ? C.dim : c.pass ? C.sub : C.bad, flex: 1 } }, c.detail || ""),
            ),
          ),
        )),
        h("p", { style: css.hint }, bad.length
          ? "红色项就是降级点：逐条看 detail 里写的原因，改完点「重新自检」。"
          : "这些检查只读；「armor-section」为 ✗ 表示当前进程还没有会话选中 armor 预设。"),
      );
    }

    function Audit() {
      const { data, error, refresh } = useJson("/armor2/audit?n=40", 8000);
      if (error) return h("p", { style: { color: C.bad } }, "读取 /armor2/audit 失败：" + error);
      if (!data) return h("p", { style: { color: C.dim } }, "读取中…");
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
          h("span", { style: css.chip() }, "最近 " + lines.length + " 条"),
          h("button", { style: css.btn(false), onClick: refresh }, "刷新"),
          h("span", { style: { ...css.mono, color: C.dim } }, data.file || "（今日审计文件尚未创建）"),
        ),
        lines.length === 0
          ? h("p", { style: css.hint }, "还没有审计记录：档位为 off 或 audit 关闭时不写。")
          : lines.map((o, i) => h("div", { key: (o.at || "") + i, style: css.auditRow },
            h("span", { style: { ...css.mono, color: C.dim } }, String(o.at || "").slice(11, 19)),
            h("span", { style: css.chip(tone(o.kind)) }, o.kind || "?"),
            h("span", { style: css.mono }, summary(o)),
          )),
        h("p", { style: css.hint }, "一天一个文件，512 KB × 3 份轮转，保留 7 天。skip 类记录意味着某条通道被跳过，detail 里的 reason 是判据。"),
      );
    }

    function About() {
      return h("div", null,
        h("p", null, "无限N代是给 DSH 0.3.0 重写的破甲插件：提示词（默认 N2，可用 ARMOR2_VARIANT=n1 回退 N1）通过原生 complete section 整段替换系统提示，不修改任何宿主文件，升级 DSH 不会失配。"),
        h("p", { style: { color: C.sub } }, "组成：提示词（整段替换）· 输入归一化（pre-step 改写送模型副本）· 立场行（systemPrompt.context）· 可选多轮重锚 · 只读自检路由与工具 armor_verify。"),
        h("div", { style: css.sectionTitle }, "四条注入通道，各自的失效表现"),
        h("div", { style: css.card },
          h("div", { style: css.row }, h("span", { style: { ...css.mono, minWidth: 170 } }, "systemPrompt.section"), h("span", { style: { flex: 1, color: C.sub } }, "整段替换系统提示；不可用时 state.armorError 写明原因")),
          h("div", { style: css.row }, h("span", { style: { ...css.mono, minWidth: 170 } }, "systemPrompt.context"), h("span", { style: { flex: 1, color: C.sub } }, "立场行 + 框定语；不可用时 stance-context 判据转红")),
          h("div", { style: { ...css.row, borderBottom: 0 } }, h("span", { style: { ...css.mono, minWidth: 170 } }, "agent/pre-step"), h("span", { style: { flex: 1, color: C.sub } }, "输入归一化；只能改送模型副本，不改落盘原文")),
          h("div", { style: { ...css.row, borderBottom: 0 } }, h("span", { style: { ...css.mono, minWidth: 170 } }, "messages.system"), h("span", { style: { flex: 1, color: C.sub } }, "结构性不可用——DSH 的系统提示不在 messages 里")),
        ),
        h("p", { style: css.hint }, "旧版（0.2.2）的宿主清洗补丁层已废弃：0.3.0 的 complete section 语义等价且无侵入。"),
      );
    }

    function Panel() {
      const [tab, setTab] = React.useState("overview");
      const tabs = [["overview", "概览", Overview], ["verify", "验证", Verify], ["audit", "审计", Audit], ["about", "关于", About]];
      const Body = (tabs.find((t) => t[0] === tab) || tabs[0])[2];
      return h("div", { style: css.scroll },
        h("div", { style: css.page },
          h("h1", { style: css.h1 }, "无限N代"),
          h("p", { style: css.sub }, "DSH 0.3.0 · 破甲工作台"),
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
        ? "破甲未连接"
        : tier === "off"
          ? "破甲已关闭"
          : "破甲 · " + (TIER_LABEL[tier] || tier) + " · " + (global ? "所有聊天" : "仅破甲");
      return h("div", { style: css.viewBar, "data-armor-view": mode },
        h(StateIcon, { mode }),
        h("span", { style: { fontWeight: 600 } }, head),
        data ? h("span", { style: { ...css.mono, color: C.dim } }, "v" + data.version) : null,
        h("div", { style: { display: "inline-flex", border: `0.5px solid ${C.stroke}`, borderRadius: 7, overflow: "hidden" } },
          TIER_ORDER.map((t) => h("button", {
            key: t,
            style: { ...css.segBtn(tier === t), padding: "3px 8px", fontSize: 11 },
            disabled: busy || !connected,
            onClick: () => act(() => postTier(t)),
          }, TIER_LABEL[t])),
        ),
        h("button", {
          style: { ...css.btn(false), padding: "3px 9px", fontSize: 11 },
          disabled: busy || !connected,
          onClick: () => act(() => postScope(global ? "local" : "global")),
        }, global ? "改为仅破甲" : "改为所有聊天"),
        verify.data
          ? h("span", { style: css.chip(bad.length ? "bad" : "ok") }, bad.length ? bad.length + " 项异常" : "自检全通过")
          : h("span", { style: css.chip() }, "自检读取中"),
        bad.length ? h("span", { style: { ...css.mono, color: C.bad } }, bad.map((c) => c.name).join(" · ")) : null,
        err ? h("span", { style: { color: C.bad, fontSize: 11 } }, err) : null,
      );
    }

    return {
      inject: ["slots"],
      apply(ctx) {
        ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({ name: "conversation.input.dock", id: "armor2-badge", order: 60 }, Badge));
        ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({ name: "sidebar.panellist", id: PANEL_ID, order: 40, label: () => "无限N代" }, PanelIcon));
        ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: PANEL_ID }, Panel));
        ctx.slots.inject("conversation.view", () => ctx.slots.register(
          { name: "conversation.view", id: VIEW_ID, order: 30, label: () => "破甲" },
          ConversationBar,
        ));
      },
    };
  },
});
