// 道轨需要的用户消息历史：拉取、与已加载的 transcript 合并、定位当前消息、抽稀刻度。
// 这里只注入 Server，所以 dev/selfcheck.js 也能在 Node 下直接运行本文件。

const PAGE_SIZE = 200;
// shortcut: 20 页 / 4000 条用户消息；真实会话超过时再考虑分页卡片。
const MAX_PAGES = 20;
const MAX_USERS = 4000;
// shortcut: 55 根刻度、间距 4 时约 330 pt；窗口非常矮时仍可能裁切。
const MAX_TICKS = 55;
const CACHE_TTL_MS = 5 * 60 * 1000;

function compareId(a, b) {
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function userFromMessage(message) {
    const time = message && message.time;
    return {
        id: String(message.id),
        text: typeof message.text === "string" ? message.text : "",
        timestamp: time && typeof time.created === "number" ? time.created : 0,
    };
}

// 按会话拉取全部用户消息：先取最新一页，再按 cursor 往旧页翻。
// 返回 { users, complete }；complete 为 false 表示因页数或条数上限提前停止。
async function fetchAllUserMessages(Server, sessionId, server) {
    const users = [];
    let cursor = null;
    let complete = true;

    for (let page = 0; page < MAX_PAGES; page++) {
        const query = cursor
            ? `limit=${PAGE_SIZE}&cursor=${Server.EncodeUri(cursor)}&type=user`
            : `limit=${PAGE_SIZE}&order=desc&type=user`;
        const path = `/api/session/${Server.EncodeUri(sessionId)}/message?${query}`;
        const res = await Server.RequestAsync("GET", path, undefined, { server, timeout: 60 });
        if (!res.ok || !res.json || !Array.isArray(res.json.data)) {
            throw new Error(res.error || `历史请求失败（${res.status}）`);
        }
        for (const message of res.json.data) {
            if (!message || message.type !== "user" || !message.id) continue;
            users.push(userFromMessage(message));
            if (users.length >= MAX_USERS) break;
        }
        const next =
            res.json.cursor && typeof res.json.cursor.next === "string" ? res.json.cursor.next : null;
        if (users.length >= MAX_USERS) {
            complete = next == null;
            break;
        }
        if (!next) {
            complete = true;
            break;
        }
        cursor = next;
        if (page === MAX_PAGES - 1) complete = false;
    }

    users.sort(compareId);
    return { users, complete };
}

// 已加载的 turns 从它们最旧的一条起是权威数据；缓存只补更旧的部分，
// 这样 revert 或更新的尾部不会被缓存加回来。
function mergeUsers(cached, turns) {
    const list = Array.isArray(turns) ? turns : [];
    let oldest = null;
    for (const turn of list) {
        if (turn && turn.messageId && (oldest == null || turn.messageId < oldest)) {
            oldest = turn.messageId;
        }
    }

    const seen = new Set();
    const merged = [];
    for (const user of Array.isArray(cached) ? cached : []) {
        if (!user || !user.id || seen.has(user.id)) continue;
        if (oldest != null && user.id >= oldest) continue;
        seen.add(user.id);
        merged.push(user);
    }
    for (const turn of list) {
        if (!turn || !turn.messageId || seen.has(turn.messageId)) continue;
        seen.add(turn.messageId);
        merged.push({
            id: turn.messageId,
            text: typeof turn.text === "string" ? turn.text : "",
            timestamp: typeof turn.timestamp === "number" ? turn.timestamp : 0,
        });
    }

    merged.sort(compareId);
    return merged;
}

// 当前可见锚点之前（含）的最后一条用户消息。锚点是助手消息时，落到该回合
// 开头的用户提问；没有锚点时取最新一条提问。
function pickActiveUser(users, activeId) {
    if (!users.length) return null;
    if (!activeId) return users[users.length - 1];
    let found = null;
    for (const user of users) {
        if (user.id <= activeId) found = user;
        else break;
    }
    return found || users[0];
}

// 让道轨能塞进 58% 高的列；卡片仍然列出全部消息。
function sampleTicks(users, activeId, max) {
    const limit = typeof max === "number" && max > 0 ? max : MAX_TICKS;
    if (users.length <= limit) return users;
    if (limit <= 1) return [users[users.length - 1]];

    // 从最旧到最新精确取 `limit` 根等距刻度，而不是可能在一超过上限时
    // 就把密度减半的 stride。
    const shown = [];
    const last = users.length - 1;
    let hasActive = false;
    for (let i = 0; i < limit; i++) {
        const user = users[Math.round((i * last) / (limit - 1))];
        shown.push(user);
        if (user.id === activeId) hasActive = true;
    }
    if (!hasActive && activeId) {
        for (const user of users) {
            if (user.id === activeId) {
                shown.push(user);
                break;
            }
        }
        shown.sort(compareId);
    }
    return shown;
}

// 摘要单行化：把消息里的换行和连续空白折叠成一个空格。
function oneLine(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
}

function tickGap(count) {
    if (count <= 32) return 8;
    if (count <= 40) return 6;
    return 4;
}

function cacheKey(server, sessionId) {
    return `${server || ""}\n${sessionId || ""}`;
}

module.exports = {
    PAGE_SIZE,
    MAX_PAGES,
    MAX_USERS,
    MAX_TICKS,
    CACHE_TTL_MS,
    fetchAllUserMessages,
    mergeUsers,
    pickActiveUser,
    sampleTicks,
    tickGap,
    oneLine,
    cacheKey,
};
