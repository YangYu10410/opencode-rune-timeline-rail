// history.js 的开发期自检。运行：node dev/selfcheck.js
const assert = require("node:assert/strict");
const history = require("../history");

function user(id, timestamp) {
    return { id, text: id, timestamp: timestamp || 0 };
}

// 合并：已加载尾部及其之后的缓存消息会被丢弃，所以 revert 能生效。
assert.deepEqual(
    history.mergeUsers([user("msg_01"), user("msg_02"), user("msg_03"), user("msg_04")], [
        { messageId: "msg_03", text: "c", timestamp: 3 },
        { messageId: "msg_05", text: "e", timestamp: 5 },
    ]).map((m) => m.id),
    ["msg_01", "msg_02", "msg_03", "msg_05"]
);

// 合并：同一个 id 只算一次，即使缓存和 turns 都包含它。
assert.deepEqual(
    history.mergeUsers([user("msg_01"), user("msg_02")], [
        { messageId: "msg_02", text: "b", timestamp: 2 },
        { messageId: "msg_03", text: "c", timestamp: 3 },
    ]).map((m) => m.id),
    ["msg_01", "msg_02", "msg_03"]
);

// 当前消息：锚点之前（含）的最后一条用户消息；锚点过旧或为空也能映射。
const users = [user("msg_01"), user("msg_02"), user("msg_03"), user("msg_05")];
assert.equal(history.pickActiveUser(users, "msg_04").id, "msg_03");
assert.equal(history.pickActiveUser(users, "msg_06").id, "msg_05");
assert.equal(history.pickActiveUser(users, "msg_00").id, "msg_01");
assert.equal(history.pickActiveUser(users, null).id, "msg_05");

// 摘要单行化：消息里的换行/连续空白折叠成空格，避免把单行高度撑成两行。
assert.equal(history.oneLine("第一行\n第二行"), "第一行 第二行");
assert.equal(history.oneLine("  a\t b \n"), "a b");
assert.equal(history.oneLine("   "), "");

// 刻度：抽稀后保持排序，并强制保留当前消息。
const many = [];
for (let i = 0; i < 100; i++) many.push(user("msg_" + String(i).padStart(3, "0")));
const activeId = "msg_055";
const ticks = history.sampleTicks(many, activeId, 10);
assert.ok(ticks.length <= 11);
assert.ok(ticks.some((m) => m.id === activeId));
assert.deepEqual(ticks.map((m) => m.id), ticks.map((m) => m.id).slice().sort());

// 刻度：抽稀漏掉的当前消息也会被强制加回，且仍然有序。
const forced = history.sampleTicks(many, "msg_056", 10);
assert.equal(forced.length, 11);
assert.ok(forced.some((m) => m.id === "msg_056"));
assert.deepEqual(forced.map((m) => m.id), forced.map((m) => m.id).slice().sort());

// 0.2.0 轻盈版：常见会话刻度更疏朗，长会话仍压回 330pt 以内避免顶出短窗口。
assert.equal(history.tickGap(10), 8);
assert.equal(history.tickGap(30), 8);
assert.equal(history.tickGap(41), 4);

// 拉取：旧页按 cursor 取，只统计用户消息，结果按 id 排序。
async function fetchCheck() {
    const calls = [];
    const Server = {
        EncodeUri: encodeURIComponent,
        async RequestAsync(method, path) {
            calls.push(path);
            if (calls.length === 1) {
                assert.ok(path.includes("order=desc&type=user"));
                return {
                    ok: true,
                    status: 200,
                    json: {
                        data: [
                            { id: "msg_05", type: "user", text: "e", time: { created: 5 } },
                            { id: "msg_04", type: "assistant", text: "d", time: { created: 4 } },
                        ],
                        cursor: { next: "c1" },
                    },
                };
            }
            assert.ok(path.includes("cursor=c1&type=user"));
            return {
                ok: true,
                status: 200,
                json: {
                    data: [
                        { id: "msg_03", type: "user", text: "c", time: { created: 3 } },
                        { id: "msg_01", type: "user", text: "a", time: { created: 1 } },
                    ],
                    cursor: { next: null },
                },
            };
        },
    };
    const result = await history.fetchAllUserMessages(Server, "ses_test", "local");
    assert.deepEqual(result.users.map((m) => m.id), ["msg_01", "msg_03", "msg_05"]);
    assert.equal(result.complete, true);
    assert.equal(calls.length, 2);
}

fetchCheck()
    .then(() => console.log("history.js 自检通过"))
    .catch((err) => {
        console.error(err);
        process.exitCode = 1;
    });
