// 右侧道轨（0.2.0 轻盈版）：折叠时只留一列疏朗刻度；移入后刻度让位，
// 在右侧展开一张无边框、随内容收缩的圆角卡片，每项两行（消息 + 时间）。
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
 *     Composer: ComposerService,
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
// 折叠时 28pt 宽的刻度带就是悬停区；高度沿用 58% / 560，展开后卡片在同一右边缘替换刻度。
const GROUP = Object.freeze({
    key: "timeline-rail-group",
    h: "58%",
    maxH: 560,
    align: "center",
    justify: "end",
});
const TICKS = Object.freeze({
    key: "timeline-rail-ticks",
    w: 28,
    h: "full",
    align: "end",
    justify: "center",
});
// 无边框、圆角更大、只包住内容高度；宽度略收，保持单行文字的可读宽度。
const CARD = Object.freeze({
    key: "timeline-rail-card",
    w: 360,
    pad: 6,
    fill: "surface-1",
    radius: 14,
    shadow: "floating",
    clip: 14,
});
// 每项固定两行：摘要 17pt + 间距 2pt + 时间 13pt，加上留白共 44pt；卡片最多显示 8 项。
const ROW_HEIGHT = 44;
const LIST_MAX_HEIGHT = ROW_HEIGHT * 8;
const ROW = Object.freeze({
    w: "full",
    h: ROW_HEIGHT,
    px: 8,
    gap: 8,
    align: "center",
    radius: 8,
    hover: "surface-hover",
    press: "surface-press",
});
const ROW_BODY = Object.freeze({ grow: 1, minW: 0, gap: 2 });
// 消息单行省略；换行会先折叠成空格，避免某条消息单独被撑高。
const ROW_TEXT = Object.freeze({ size: 12.5, lineHeight: 17, noWrap: true, truncate: true });
const ROW_TIME = Object.freeze({
    size: 10.5,
    lineHeight: 13,
    color: "text-weaker",
    tabular: true,
    noWrap: true,
});
const ROW_MARK = Object.freeze({ h: 2, radius: 1 });
const FOOTER = Object.freeze({
    size: 11,
    color: "text-weaker",
    px: 8,
    pt: 2,
    pb: 4,
    wrap: true,
});
const TICK_ROW = Object.freeze({ w: 28, align: "center", justify: "end", cursor: "pointer" });
const TICK = Object.freeze({ h: 2, radius: 1 });
// scrollToIndex 只把目标行滚进视野；多滚几行，让高亮行尽量落在列表中间。
const CENTER_ROWS = 4;

/**
 * @param {number} count
 */
function listHeight(count) {
    return Math.min(LIST_MAX_HEIGHT, Math.max(ROW_HEIGHT, count * ROW_HEIGHT));
}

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
    const text = history.oneLine(user.text);
    return text || I18n.T("card.noText");
}

/**
 * @param {UserMessage} user
 * @param {I18nService} I18n
 */
function messageHelp(user, I18n) {
    const text = messageLabel(user, I18n);
    if (!user.timestamp) return text;
    return `${I18n.Date(user.timestamp, "dateTime")}  ${text}`;
}

/**
 * @param {RailEnv} env
 * @param {string} sid
 * @param {UserMessage[]} users
 * @param {string | null} activeId
 * @param {boolean} loading
 * @param {boolean} complete
 */
function buildCard(env, sid, users, activeId, loading, complete) {
    const view = env.view;
    const I18n = env.services.I18n;
    const Timeline = env.services.Timeline;
    const motion = view.reducedMotion ? "none" : "fade slide-right";

    const list = ui.virtualList({
        key: `timeline-rail-list-${env.state.openSeq}`,
        w: "full",
        h: listHeight(users.length),
        count: users.length,
        estimatedRowHeight: ROW_HEIGHT,
        gap: 0,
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
                    help: messageHelp(user, I18n),
                    helpSide: "left",
                    onPress: view.Handler(() => {
                        Timeline.ScrollToMessage(sid, user.id, { highlight: true });
                    }),
                },
                [
                    ui.col(ROW_BODY, [
                        ui.text(text, ROW_TEXT, { color: active ? "accent" : "text-weak" }),
                        user.timestamp > 0
                            ? ui.text(I18n.Date(user.timestamp, "time"), ROW_TIME)
                            : null,
                    ]),
                    ui.box(ROW_MARK, {
                        w: active ? 16 : 10,
                        fill: active ? "accent" : "text-faint",
                        opacity: active ? 1 : 0.5,
                    }),
                ]
            );
        },
    });

    const footer = complete
        ? null
        : ui.text(I18n.T("card.truncated", { count: users.length }), FOOTER);

    return ui.col(CARD, { enter: motion, exit: motion }, [list, footer]);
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
    // 卡片打开后全量历史才返回时会在前面插入更旧的消息，原来打开时的下标会偏移；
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

    // 每根刻度仍保留 28pt 宽的点击区；高度 = 2pt 细线 + 空气间距。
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
                    w: activeTick ? 16 : 8,
                    fill: activeTick ? "accent" : "text-faint",
                    opacity: activeTick ? 1 : 0.5,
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
            // 展开时卡片替换刻度占满右边缘，悬停区域不变，指针不会因切换而误触发 leave。
            state.hovered
                ? buildCard(env, sid, users, activeId, loading, complete)
                : ticksCol,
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
    // Delivery() 只在当前页有可编辑 composer 时返回非空；设置页和子代理页都为空，借它判断该不该画道轨。
    // shortcut: 依赖宿主 composer_editable 的语义，宿主改了 Composer.Delivery 后需要复查这里。
    const delivery = env.services.Composer.Delivery();
    const session = sid ? env.services.Sessions.Get(sid, props.server) : null;
    const server = session ? session.serverId : props.server;
    if (!sid || narrow || !shown || !delivery) {
        env.state.hovered = false;
        env.state.scrollTarget = -1;
        env.state.scrollUserId = null;
        env.state.scrollLength = 0;
    }
    const version = [
        env.changed.Version(),
        sid || "",
        server || "",
        env.visible.Version(),
        narrow ? 1 : 0,
        delivery ? 1 : 0,
        env.services.I18n.Locale().id,
        env.view.reducedMotion ? 1 : 0,
        env.state.hovered ? 1 : 0,
        env.state.scrollTarget,
        env.state.generation,
    ].join(":");

    return env.view.Memo("timeline-rail", version, () => {
        if (!sid || narrow || !shown || !delivery) return null;
        return build(env, sid, server);
    });
}

module.exports = { render };
