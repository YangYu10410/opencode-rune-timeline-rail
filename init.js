// 时间线道轨的窗口半边：管理历史缓存、重绘信号和 overlay 槽位；
// rail.js 负责绘制，history.js 负责存储和拉取。

const plugin = require("@opencode/plugin");
const history = require("./history");
const rail = require("./rail");

module.exports = plugin.defineWindow((ctx) => {
    const Timeline = ctx.GetService("Timeline");
    const Server = ctx.GetService("Server");
    const Sessions = ctx.GetService("Sessions");
    const Store = ctx.GetService("Store");
    const I18n = ctx.GetService("I18n");
    const App = ctx.GetService("App");
    const Layout = ctx.GetService("Layout");
    const Composer = ctx.GetService("Composer");
    const Console = ctx.GetService("Console");

    const visible = Store.Value("visible", true);
    const changed = ctx.CreateSignal();
    const state = {
        hovered: false,
        openSeq: 0,
        scrollTarget: -1,
        scrollUserId: null,
        scrollLength: 0,
        generation: 0,
        cache: new Map(),
    };

    function ensureHistory(sessionId, server) {
        if (!sessionId) return;
        const key = history.cacheKey(server, sessionId);
        const now = Date.now();
        const cached = state.cache.get(key);
        if (cached && (cached.loading || now - cached.fetchedAt < history.CACHE_TTL_MS)) {
            return;
        }

        const entry = cached || { users: [], fetchedAt: 0, complete: true, loading: false };
        entry.loading = true;
        state.cache.set(key, entry);
        state.generation += 1;
        changed.Fire();

        task.spawn(async () => {
            try {
                const result = await history.fetchAllUserMessages(Server, sessionId, server);
                entry.users = result.users;
                entry.complete = result.complete;
                entry.fetchedAt = Date.now();
            } catch (err) {
                const reason = err && err.message ? err.message : String(err);
                Console.Warn(`会话 ${sessionId} 的历史加载失败：${reason}`);
            } finally {
                entry.loading = false;
                state.generation += 1;
                changed.Fire();
            }
        });
    }

    Sessions.RoutedChanged.Connect(() => {
        state.hovered = false;
        state.scrollTarget = -1;
        state.scrollUserId = null;
        // 信号 payload 是精简会话，没有 serverId；用 Routed() 取完整会话，
        // 否则缓存 key 会写成 "\n<sid>"，而 rail 用 "<server>\n<sid>" 读不到。
        const routed = Sessions.Routed();
        if (routed) ensureHistory(routed.id, routed.serverId);
        changed.Fire();
    });
    Timeline.Changed.Connect(() => changed.Fire());
    Timeline.ActiveMessageChanged.Connect(() => changed.Fire());
    Server.Connected.Connect((connected) => {
        if (!connected) return;
        const routed = Sessions.Routed();
        if (routed) ensureHistory(routed.id, routed.serverId);
    });
    App.ReducedMotionChanged.Connect(() => changed.Fire());
    I18n.Changed.Connect(() => changed.Fire());
    visible.Changed.Connect(() => changed.Fire());

    ctx.AddSlot({
        id: "rail",
        at: "window.overlay",
        render: (view, props) =>
            rail.render({
                view,
                props,
                services: { Timeline, Sessions, Layout, Composer, I18n },
                state,
                changed,
                visible,
            }),
    });

    ctx.AddCommand({
        id: "toggle",
        title: I18n.T("command.toggle"),
        description: I18n.T("command.toggle.description"),
        keywords: "timeline rail messages 时间线 道轨",
        section: "navigation",
        run: () => {
            state.hovered = false;
            state.scrollTarget = -1;
            state.scrollUserId = null;
            visible.Set(!visible.Get());
            changed.Fire();
        },
    });

    const initial = Sessions.Routed();
    if (initial) ensureHistory(initial.id, initial.serverId);
    task.defer(() => {
        const routed = Sessions.Routed();
        if (routed) ensureHistory(routed.id, routed.serverId);
    });
});
