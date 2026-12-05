// 右侧道轨：一条窄的悬停区放刻度，悬停时展开一张列出全部用户消息的虚拟列表卡片。
// 它挂在 window.overlay 里，不占布局，空白区域会把指针事件透传给下面的界面。

const ui = require("@opencode/ui");
const history = require("./history");

/**
 * @typedef {{ id: string, text: string, timestamp: number }} UserMessage
 * @typedef {{ users: UserMessage[], fetchedAt: number, complete: boolean, loading: boolean }} CacheEntry
 * @typedef {{
 *   view: View,
 *   props: SlotProps,
 *   services: {
 *     Timeline: TimelineService,
 *     Sessions: SessionsService,
 *     Layout: LayoutService,
 *     I18n: I18nService,
 *   },
 *   state: {
 *     hovered: boolean,
 *     openSeq: number,
 *     scrollTarget: number,
 *     scrollUserId: string | null,
 *     scrollLength: number,
 *     generation: number,
 *     cache: Map<string, CacheEntry>,
 *   },
 *   changed: ScriptSignal<any[]>,
 *   visible: StoreValue<boolean>,
 * }} RailEnv
 */

const ROOT = Object.freeze({ key: "timeline-rail-root", h: "full", align: "center", justify: "end" });
// 旧插件的道轨把高度限制在窗口的 58%；这里外层组合同样限高，刻度列在其中居中。
// 55 根刻度、间距 4 时约 330 pt，桌面窗口里能放进这个高度。
const GROUP = Object.freeze({
    key: "timeline-rail-group",
    h: "58%",
    maxH: 560,
    align: "center",
    justify: "end",
    gap: 10,
});
const TICKS = Object.freeze({
    key: "timeline-rail-ticks",
    w: 28,
    h: "full",
    align: "end",
    justify: "center",
});
const CARD = Object.freeze({
    key: "timeline-rail-card",
    w: 376,
    h: "full",
    minH: 0,
    fill: "surface-1",
    radius: 10,
    border: "border-weak",
    borderWidth: 0.5,
    shadow: "floating",
    clip: 10,
});
const HEADER = Object.freeze({
    key: "timeline-rail-header",
    w: "full",
    px: 12,
    pt: 10,
    pb: 8,
    gap: 8,
    align: "center",
});
const COUNT = Object.freeze({
    size: 12,
    weight: "medium",
    color: "text-weak",
    grow: 1,
    minW: 0,
    truncate: true,
});
const FOOTER = Object.freeze({
    size: 11,
    color: "text-weaker",
    px: 12,
    pt: 4,
    pb: 10,
    wrap: true,
});
const ROW = Object.freeze({
    w: "full",
    minH: 32,
    px: 10,
    py: 7,
    gap: 8,
    align: "center",
    radius: 6,
    hover: "surface-hover",
    press: "surface-press",
    hoverTransition: "instant",
});
const ROW_TEXT = Object.freeze({ size: 12.5, lineHeight: 17, wrap: true, maxLines: 2 });
const ROW_TIME = Object.freeze({
    size: 10.5,
    color: "text-weaker",
    tabular: true,
    noWrap: true,
});
const TICK_ROW = Object.freeze({
    w: 28,
    align: "center",
    justify: "end",
    cursor: "pointer",
});
const TICK = Object.freeze({ h: 2, radius: 1 });
// scrollToIndex 只把目标行滚进视野；多滚几行，让高亮行尽量落在列表中间。
// 4 行在常见行高下约半屏，窗口很矮时也不会把高亮行顶出视野。
const CENTER_ROWS = 4;

/**
 * @param {number} index
 * @param {number} count
 */
function centerTarget(index, count) {
    if (index < 0 || count <= 0) return -1;
    return Math.min(index + CENTER_ROWS, count - 1);
}

/**
 * @param {UserMessage} user
 * @param {I18nService} I18n
 */
function messageLabel(user, I18n) {
    const text = user.text.trim();
    return text || I18n.T("card.noText");
}

/**
 * @param {RailEnv} env
 * @param {string} sid
 * @param {UserMessage[]} users
 * @param {string | null} activeId
 * @param {number} activeIndex
 * @param {boolean} loading
 * @param {boolean} complete
 */
function buildCard(env, sid, users, activeId, activeIndex, loading, complete) {
    const view = env.view;
    const I18n = env.services.I18n;
    const Timeline = env.services.Timeline;
    const motion = view.reducedMotion ? "none" : "fade slide-right";

    const header = ui.row(HEADER, [
        ui.text(I18n.T("card.count", { count: users.length }), COUNT),
        loading ? ui.loader({ size: 12 }) : null,
    ]);

    // 宿主按列表 key 去重 scrollToIndex；每次展开换 key，重开时才会重新滚到当前消息。
    const list = ui.virtualList({
        key: `timeline-rail-list-${env.state.openSeq}`,
        w: "full",
        grow: 1,
        minH: 0,
        count: users.length,
        estimatedRowHeight: 46,
        gap: 1,
        version: `${users.length}:${activeId || ""}:${loading ? 1 : 0}:${I18n.Locale().id}`,
        rowKey: (index) => users[index].id,
        scrollToIndex: env.state.scrollTarget,
        renderRow: (index) => {
            const user = users[index];
            const active = user.id === activeId;
            const text = messageLabel(user, I18n);
            return ui.row(
                ROW,
                {
                    key: user.id,
                    label: text.slice(0, 200),
                    fill: active ? "surface-selected" : undefined,
                    onPress: view.Handler(() => {
                        Timeline.ScrollToMessage(sid, user.id, { highlight: true });
                    }),
                },
                [
                    ui.box({
                        w: 2,
                        h: active ? 18 : 12,
                        radius: 1,
                        fill: active ? "accent" : "text-faint",
                        opacity: active ? 1 : 0.5,
                    }),
                    ui.col({ grow: 1, minW: 0, gap: 2 }, [
                        ui.text(text, ROW_TEXT, {
                            color: active ? "text-strong" : "text-base",
                        }),
                        user.timestamp > 0
                            ? ui.text(I18n.Date(user.timestamp, "time"), ROW_TIME)
                            : null,
                    ]),
                ]
            );
        },
    });

    const footer = complete
        ? null
        : ui.text(I18n.T("card.truncated", { count: users.length }), FOOTER);

    return ui.col(CARD, { enter: motion, exit: motion }, [header, list, footer]);
}

/**
 * @param {RailEnv} env
 * @param {string} sid
 * @param {string | undefined} server
 */
function build(env, sid, server) {
    const view = env.view;
    const Timeline = env.services.Timeline;
    const I18n = env.services.I18n;
    const state = env.state;

    const turns = Timeline.Turns(sid).filter((turn) => turn.role === "user");
    const cached = state.cache.get(history.cacheKey(server, sid));
    const users = history.mergeUsers(cached ? cached.users : [], turns);
    if (!users.length) return null;

    const active = history.pickActiveUser(users, Timeline.ActiveMessage());
    const activeId = active ? active.id : null;
    const activeIndex = active ? users.indexOf(active) : -1;
    // 卡片打开后全量历史才返回时，会在前面插入更旧的消息，原来打开时的下标会偏移。
    // 把同一条消息保持在中间附近；当前消息本身变化时不强行移动卡片。
    if (state.hovered && state.scrollUserId && users.length !== state.scrollLength) {
        let index = -1;
        for (let i = 0; i < users.length; i++) {
            if (users[i].id === state.scrollUserId) {
                index = i;
                break;
            }
        }
        state.scrollTarget = centerTarget(index >= 0 ? index : activeIndex, users.length);
        state.scrollLength = users.length;
    }
    const ticks = history.sampleTicks(users, activeId, history.MAX_TICKS);
    const gap = history.tickGap(ticks.length);
    const loading = !!(cached && cached.loading);
    const complete = !cached || cached.complete !== false;

    // 每根刻度是一个 28 x (2 + 间距) 的点击区，2 pt 的线居中；只点 2 pt 的线太难命中。
    const hit = 2 + gap;
    const nodes = ticks.map((user) => {
        const activeTick = user.id === activeId;
        return ui.row(
            TICK_ROW,
            {
                key: user.id,
                h: hit,
                role: "button",
                label: messageLabel(user, I18n).slice(0, 120),
                onPress: view.Handler(() => {
                    Timeline.ScrollToMessage(sid, user.id, { highlight: true });
                }),
            },
            [
                ui.box(TICK, {
                    w: activeTick ? 18 : 10,
                    fill: activeTick ? "accent" : "text-faint",
                    opacity: activeTick ? 1 : 0.55,
                }),
            ]
        );
    });

    const ticksCol = ui.col(TICKS, { gap: 0 }, nodes);

    const group = ui.row(
        GROUP,
        {
            role: "region",
            label: I18n.T("rail.label"),
            onHover: view.Handler((event) => {
                if (event.kind !== "hover") return;
                const entered = event.entered === true;
                if (entered === state.hovered) return;
                state.hovered = entered;
                if (entered) state.openSeq += 1;
                state.scrollTarget = entered ? centerTarget(activeIndex, users.length) : -1;
                state.scrollUserId = entered ? activeId : null;
                state.scrollLength = entered ? users.length : 0;
                env.changed.Fire();
            }),
        },
        [
            state.hovered
                ? buildCard(env, sid, users, activeId, activeIndex, loading, complete)
                : null,
            ticksCol,
        ]
    );

    return ui.row(ROOT, { pin: { right: 14, top: 0, bottom: 0 } }, [group]);
}

/** @param {RailEnv} env */
function render(env) {
    const props = env.props;
    const sid = props.sessionId;
    const narrow = env.services.Layout.Narrow();
    const shown = env.visible.Get();
    const session = sid ? env.services.Sessions.Get(sid, props.server) : null;
    const server = session ? session.serverId : props.server;
    const version = [
        env.changed.Version(),
        sid || "",
        server || "",
        env.visible.Version(),
        narrow ? 1 : 0,
        env.services.I18n.Locale().id,
        env.view.reducedMotion ? 1 : 0,
        env.state.hovered ? 1 : 0,
        env.state.scrollTarget,
        env.state.generation,
    ].join(":");

    return env.view.Memo("timeline-rail", version, () => {
        if (!sid || narrow || !shown) return null;
        return build(env, sid, server);
    });
}

module.exports = { render };
