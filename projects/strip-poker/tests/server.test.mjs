// The package's server side: the clothes it reads for the setup screen, and what it does after a hand. The Engine is a
// stand-in that records what is asked of it.
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { callDown, deal, packageFolder, table } from "./helpers.mjs";

const { activate, selfCheck } = await import(pathToFileURL(join(packageFolder, "server.mjs")).href);
const PNG = "iVBORw0KGgo=";

async function host({ outfits = {}, cards = {}, connections, agents = [], metadata = {}, reactions, paint, generating = false, queue = false, persona = "a", mode = "conversation", files = new Map(), missingModel = null } = {}) {
  const chat = { mode, characterIds: ["b", "c"], personaId: persona, connectionId: "chat-model", metadata };
  const calls = { requests: [], model: [], warnings: [], metadata: [], patches: [] };
  const messages = [{ id: "m0", role: "user", characterId: null, content: "Deal me in.", extra: "{}" }];
  const game = { view: null, state: null };
  let saved = 0;
  const images = {
    save: (chatId) => (++saved === 1 ? `${chatId}/table.png` : `${chatId}/table-${saved}.png`),
    addToChatGallery: async () => ({ id: "g1" }),
  };
  const card = (id) => ({
    id,
    data: JSON.stringify({ name: id.toUpperCase(), description: `${id} is a sailor.`, extensions: { appearance: `${id} has red hair` }, ...cards[id] }),
    avatarPath: `/api/avatars/file/${id}.png`,
  });
  const answer = (method, url, payload) => {
    if (url === "/api/turn-games/chat/state") return { view: game.view };
    if (url === "/api/connections") return connections ?? [{ id: "pictures", provider: "image_generation", defaultForAgents: "true" }];
    if (url === "/api/agents") return agents;
    if (url === "/api/app-settings/ui") return null;
    if (url === "/api/characters/avatar-generation") return paint ? paint(payload) : { image: `data:image/png;base64,${PNG}`, provider: "p", model: "m" };
    if (method === "PATCH") return { id: url.split("/").pop() };
    throw new Error(`Unexpected ${method} ${url}`);
  };
  let engine, command, routes, context;
  await activate({
    app: {
      activeGenerations: new Map(generating ? [["chat", {}]] : []),
      async inject({ method, url, headers, payload }) {
        calls.requests.push({ method, url, payload });
        assert.equal(headers["x-marinara-csrf"], "1");
        return { statusCode: 200, body: JSON.stringify(answer(method, url, payload)) };
      },
    },
    api: {
      media: { read: async (url) => ({ bytes: new TextEncoder().encode(url), mimeType: "image/png" }) },
      registerTurnGameEngine: (registered) => ((engine = registered), () => {}),
      registerConversationCommand: (registered) => ((command = registered), () => {}),
      registerPromptContext: (registered) => ((context = registered), () => {}),
      files: {
        readText: async (path) => files.get(path) ?? null,
        write: async (path, data) => void files.set(path, data),
        remove: async (path) => files.delete(path),
      },
      registerRoutes: async (registered, options) => ((routes = { registered, options }), () => {}),
      runtime: {
        json: { parseJsonish: JSON.parse },
        logger: { warn: (error, message) => calls.warnings.push([message, error.message]) },
        languageModels: {
          resolveForRequest: async (request) => (request.connectionId && request.connectionId === missingModel) ? null : ({
            async chatComplete(prompt) {
              calls.model.push({ request, prompt });
              if (reactions instanceof Error) throw reactions;
              if (typeof reactions === "function") return { content: JSON.stringify(await reactions(prompt)) };
              return { content: JSON.stringify(reactions ?? { reactions: [{ id: "c", text: "Ha!" }, { id: "b", text: "My boots…" }, { id: "a", text: "I speak for you" }] }) };
            },
          }),
        },
        persistence: {
          getChat: async (id) => (id === "chat" ? chat : null),
          async updateChatMetadata(input) {
            assert.equal(input.chatId, "chat");
            calls.metadata.push(input.metadata);
            chat.metadata = input.metadata;
          },
          // The Engine's queued patch: keys merge, undefined removes one.
          ...(queue
            ? {
                async patchChatMetadata(chatId, patch) {
                  assert.equal(chatId, "chat");
                  const change = typeof patch === "function" ? await patch({ ...chat.metadata }) : patch;
                  calls.patches.push(change);
                  const next = { ...chat.metadata, ...change };
                  for (const [key, value] of Object.entries(change)) if (value === undefined) delete next[key];
                  chat.metadata = next;
                },
              }
            : {}),
          listMessages: async () => [...messages],
          async appendMessages(_chatId, inputs) {
            const added = inputs.map((input, i) => ({ id: `m${messages.length + i}`, ...input, extra: JSON.stringify(input.extra ?? {}) }));
            messages.push(...added);
            return added;
          },
        },
        resources: { getCharacters: async (ids) => ids.map(card), listPersonas: async (ids) => ids.map(card) },
        wardrobe: {
          active: async (id, options) => {
            assert.deepEqual(options, { chatId: "chat" });
            return { outfit: outfits[id] ? { name: "Outfit", summary: "", description: outfits[id] } : null };
          },
        },
        integrations: { images },
      },
    },
  });
  const request = async (method, path, body) => {
    for (const route of routes.registered) {
      const names = [];
      const pattern = route.path.replace(/:(\w+)/g, (_, name) => (names.push(name), "([^/]+)"));
      const match = new RegExp(`^${pattern}$`).exec(path);
      if (route.method !== method || !match) continue;
      const params = Object.fromEntries(names.map((name, i) => [name, match[i + 1]]));
      const result = await route.handler(new Request("http://x"), { params, body });
      return result instanceof Response ? { status: result.status, ...(await result.json()) } : result;
    }
    throw new Error(`No route ${method} ${path}`);
  };
  const finishHand = (config, cardsRank) => {
    const state = callDown(engine, deal(engine, table("a", "b", "c"), { gameId: "game1", ...config }, cardsRank));
    game.state = state;
    game.view = engine.publicView(state, "a");
    return state;
  };
  /** Deals the game's next hand and plays it out. */
  const nextHand = () => {
    let state = game.state;
    const result = engine.applyMove(state, engine.currentSeat(state), { type: "next_hand" });
    if (!result.ok) throw new Error(result.error);
    state = callDown(engine, result.state);
    game.state = state;
    game.view = engine.publicView(state, "a");
    return state;
  };
  /** Deals a hand and leaves it in play. */
  const midHand = (config, cardsRank) => {
    game.state = deal(engine, table("a", "b", "c"), { gameId: "game1", ...config }, cardsRank);
    game.view = engine.publicView(game.state, "a");
  };
  return { calls, messages, command, routes, context: (input) => context(input), files, engine, request, finishHand, nextHand, midHand, chat, images, game };
}

const NO_CHIPS = {
  chipMode: "none",
  clothing: { a: ["coat", "shirt", "jeans"], b: ["boots", "blue dress"], c: ["scarf", "shirt", "skirt"] },
};
const posted = async (engine) => {
  await engine.request("POST", "/chat/hands/1");
  await engine.request("GET", "/chat/hands/game1/1/reactions");
  return engine.request("GET", "/chat/hands/game1/1/picture");
};

test("it registers under its own names only", async () => {
  await selfCheck();
  const { command, routes } = await host();
  assert.equal(command.commandType, "strip-poker");
  assert.deepEqual(command.tags, ["strip-poker"]);
  assert.equal(routes.options.prefix, "/api/strip-poker");
});

describe("starting clothes", () => {
  const itemsOf = async (outfit) => {
    const { seats } = await (await host({ outfits: { b: outfit } })).request("GET", "/chat/seats");
    return seats.find((seat) => seat.seatId === "b").items;
  };
  test("an outfit's prose becomes separate items, the outermost first", async () => {
    assert.deepEqual(
      await itemsOf("She wears a fitted white linen blouse tucked into high-waisted navy trousers, with brown leather boots and a red silk scarf."),
      ["red silk scarf", "brown leather boots", "fitted white linen blouse", "high-waisted navy trousers"],
    );
    assert.deepEqual(await itemsOf("Black leather jacket over a grey t-shirt; ripped jeans, white socks & sneakers"), [
      "Black leather jacket", "sneakers", "white socks", "grey t-shirt", "ripped jeans",
    ]);
    assert.deepEqual(await itemsOf("A navy peacoat on top, rainboots, and what he calls a baker's cap"), [
      "baker's cap", "navy peacoat", "rainboots",
    ]);
    assert.deepEqual(await itemsOf("- Top: green sweater\n- Bottom: denim shorts\n- Shoes: sandals"), [
      "sandals", "green sweater", "denim shorts",
    ]);
  });
  test("what is not clothing is left out; without a Wardrobe outfit the chat dresses a player, else everyday clothes", async () => {
    assert.deepEqual(await itemsOf("A relaxed look with her hair down, smiling."), ["shoes", "socks", "t-shirt", "jeans", "underwear"]);
    const engine = await host({ reactions: { a: ["leather jacket", "jeans"], b: "a red dress and black heels" } });
    const { seats } = await engine.request("GET", "/chat/seats");
    const byId = Object.fromEntries(seats.map((seat) => [seat.seatId, seat]));
    assert.equal(byId.a.outfit, "From the chat");
    assert.ok(byId.a.items.includes("leather jacket") && byId.a.items.includes("jeans"));
    assert.equal(byId.b.outfit, "From the chat");
    assert.ok(byId.b.items.some((item) => /dress/.test(item)));
    assert.equal(byId.c.outfit, "Everyday clothes");
    assert.ok(byId.c.items.length >= 4);
    assert.equal(engine.calls.model.length, 1);
  });
  test("a game a character starts deals everyone in with their outfit; a card under 18 is not seated", async () => {
    const { command } = await host({ outfits: { b: "A red dress and black heels" }, cards: { c: { description: "Age: 16" } } });
    const start = await command.startConfig({ chatId: "chat", botCharacterIds: ["b", "c"], humanSeatId: "a" });
    assert.deepEqual(start.botCharacterIds, ["b"]);
    assert.deepEqual(start.config.clothing.b, ["black heels", "red dress"]);
  });
  test("seats without a stated adult age are marked for the blanket", async () => {
    const { seats } = await (await host({ cards: { b: { age: 30 } } })).request("GET", "/chat/seats");
    assert.deepEqual(Object.fromEntries(seats.map((seat) => [seat.seatId, seat.blanket])), { a: true, b: false, c: true });
  });
  test("a seat with no card gets no age box", async () => {
    const { seats } = await (await host({ persona: null })).request("GET", "/chat/seats");
    assert.equal(seats.find((seat) => seat.human).blanket, false);
  });
  test("saving an age writes the card's age field; under 18 is refused", async () => {
    const engine = await host();
    assert.deepEqual(await engine.request("POST", "/chat/seats/c/age", { age: 30 }), { ok: true });
    const patch = engine.calls.requests.find((call) => call.method === "PATCH");
    assert.equal(patch.url, "/api/characters/c");
    assert.equal(patch.payload.data.extensions.age, 30);
    assert.equal(patch.payload.data.extensions.appearance, "c has red hair");
    const before = engine.calls.requests.length;
    for (const age of [16, "x", 400]) assert.equal((await engine.request("POST", "/chat/seats/c/age", { age })).status, 400);
    assert.equal((await engine.request("POST", "/chat/seats/zz/age", { age: 30 })).status, 404);
    const young = await host({ cards: { c: { age: 16 } } });
    assert.equal((await young.request("POST", "/chat/seats/c/age", { age: 30 })).status, 403);
    assert.ok(!young.calls.requests.some((call) => call.method === "PATCH"));
    const { seats } = await young.request("GET", "/chat/seats");
    assert.equal(seats.find((seat) => seat.seatId === "c").blanket, false);
    assert.equal(engine.calls.requests.length, before);
  });
  test("a character's start names every seat, the persona by its card's name", async () => {
    const { command } = await host();
    const start = await command.startConfig({ chatId: "chat", botCharacterIds: ["b", "c"], humanSeatId: "a" });
    assert.deepEqual(start.config.seatNames, { a: "A", b: "B", c: "C" });
  });
});

describe("after a hand", () => {
  test("the outcome is posted once, however often it is asked for", async () => {
    const engine = await host();
    engine.finishHand(NO_CHIPS, "b>a>c");
    await Promise.all([engine.request("POST", "/chat/hands/1"), engine.request("POST", "/chat/hands/1")]);
    await posted(engine);
    const outcomes = engine.messages.filter((message) => message.content.includes("**Strip Poker, hand 1**"));
    assert.equal(outcomes.length, 1);
    const [{ role, characterId, content }] = outcomes;
    assert.deepEqual([role, characterId], ["assistant", null]);
    assert.match(content, /b wins/);
    assert.match(content, /a loses: coat\./);
    assert.match(content, /c loses: scarf\./);
    assert.match(content, /- a: shirt and jeans/);
    assert.match(content, /- b: boots and blue dress/);
  });
  test("a restarted server does not post it again", async () => {
    const first = await host();
    first.finishHand(NO_CHIPS, "b>a>c");
    await posted(first);
    const second = await host();
    second.finishHand(NO_CHIPS, "b>a>c");
    second.messages.push(...first.messages);
    const before = second.messages.length;
    assert.deepEqual(await second.request("POST", "/chat/hands/1"), { posted: false });
    assert.equal(second.messages.length, before);
  });
  test("a character dealer speaks the outcome", async () => {
    const engine = await host();
    engine.finishHand({ ...NO_CHIPS, dealerCharacterId: "c" }, "b>a>c");
    await posted(engine);
    assert.equal(engine.messages[1].characterId, "c");
  });
  test("the characters react as themselves, knowing what everyone wears; the persona is never spoken for", async () => {
    const engine = await host();
    engine.finishHand(NO_CHIPS, "b>a>c");
    await posted(engine);
    assert.deepEqual(
      engine.messages.slice(2).map(({ role, characterId, content }) => [role, characterId, content]),
      [["assistant", "c", "Ha!"], ["assistant", "b", "My boots…"]],
    );
    const [{ request, prompt }] = engine.calls.model;
    assert.deepEqual(request, { connectionId: "chat-model" });
    assert.match(prompt[0].content, /b is a sailor/);
    assert.match(prompt[1].content, /Deal me in/);
    assert.match(prompt[1].content, /- c: shirt and skirt/);
    assert.match(prompt[1].content, /lost so far: coat/);
  });
  test("reactions are told exactly what came off", async () => {
    const engine = await host();
    engine.finishHand(NO_CHIPS, "b>a>c");
    await posted(engine);
    const prompt = engine.calls.model.at(-1).prompt.map((message) => message.content).join("\n");
    assert.match(prompt, /a just lost: coat/);
    assert.match(prompt, /c just lost: scarf/);
  });
  test("winners_losers: only the winner and whoever lost clothing react", async () => {
    const engine = await host({ reactions: { reactions: [{ id: "b", text: "Mine!" }] } });
    engine.finishHand({ chipMode: "normal", reactWho: "winners_losers", clothing: NO_CHIPS.clothing }, "b>a>c");
    await posted(engine);
    const system = engine.calls.model.at(-1).prompt[0].content;
    assert.match(system, /\(id: b\)/);
    assert.doesNotMatch(system, /\(id: c\)/);
  });
  const LAST = { chipMode: "none", clothing: { a: ["hat"], b: ["hat", "coat"], c: ["hat"] } };
  test("the last hand posts a recap with the game's one final picture", async () => {
    for (const drawWhen of ["game_end", "every_hand"]) {
      const engine = await host();
      engine.finishHand({ ...LAST, drawWhen }, "b>a>c");
      assert.deepEqual(await posted(engine), { picture: "ready" });
      const recap = engine.messages.find((message) => message.content.startsWith("**Strip Poker — game over**"));
      assert.ok(recap, drawWhen);
      assert.match(recap.content, /b wins the game/i);
      assert.match(recap.content, /- b: hat and coat/);
      const generated = engine.calls.requests.filter((call) => call.url === "/api/characters/avatar-generation");
      assert.equal(generated.length, 1, drawWhen);
      assert.equal(engine.calls.requests.find((c) => c.method === "PATCH").url, `/api/chats/chat/messages/${recap.id}/extra`);
    }
  });
  test("with manual pictures the recap comes without one", async () => {
    const engine = await host();
    engine.finishHand({ ...LAST, drawWhen: "manual" }, "b>a>c");
    assert.deepEqual(await posted(engine), { picture: "none" });
    assert.ok(engine.messages.some((message) => message.content.startsWith("**Strip Poker — game over**")));
  });
  test("the picture is made with everyone's avatar, the persona's included, and hung on the outcome message", async () => {
    const engine = await host();
    engine.finishHand(NO_CHIPS, "b>a>c");
    assert.deepEqual(await posted(engine), { picture: "ready" });
    const { payload } = engine.calls.requests.find((call) => call.url === "/api/characters/avatar-generation");
    assert.equal(payload.connectionId, "pictures");
    assert.equal(payload.referenceImages.length, 3);
    assert.match(payload.promptOverrides[0].prompt, /a, an adult: a has red hair; wearing shirt and jeans/);
    assert.match(payload.promptOverrides[0].prompt, /b, an adult.*wearing boots and blue dress/);
    const patch = engine.calls.requests.find((call) => call.method === "PATCH");
    assert.equal(patch.url, "/api/chats/chat/messages/m1/extra");
    assert.equal(patch.payload.attachments[0].url, "/api/gallery/file/chat/table.png");
    assert.equal(patch.payload.attachments[0].galleryId, "g1");
  });
  const STRIPPED = { ...NO_CHIPS, clothing: { ...NO_CHIPS.clothing, a: ["shirt", "jeans"], c: ["dress", "bra"] } };
  const adults = { a: { age: 30 }, b: { age: 41 }, c: { age: 25 } };
  const drawn = async (cards) => {
    const engine = await host({ cards });
    engine.finishHand(STRIPPED, "b>a>c");
    await posted(engine);
    const request = engine.calls.requests.find((call) => call.url === "/api/characters/avatar-generation");
    if (!request) return null; // a card under 18 stops the table: no picture at all
    const { prompt, negativePrompt } = request.payload.promptOverrides[0];
    return { prompt, negativePrompt, line: (name) => prompt.split("\n").find((row) => row.startsWith(`- ${name},`)) };
  };
  test("without a stated adult age for every seat, the picture keeps the blanket and the nudity guard", async () => {
    for (const cards of [
      {},
      { ...adults, b: {} },
      { ...adults, b: { description: "b looks after her 45-year-old mother." } },
      { ...adults, b: { age: 16 } },
      { ...adults, b: { age: 30, description: "b is a sailor.\nAge: 16" } },
    ]) {
      const picture = await drawn(cards);
      if (!picture) continue;
      const { line, negativePrompt } = picture;
      assert.match(line("a"), /wrapped from the shoulders down in a large thick blanket$/);
      assert.match(line("c"), /wrapped from the shoulders down in a large thick blanket$/);
      assert.match(negativePrompt, /nudity/);
    }
  });
  test("when every seat states an adult age, the picture shows exactly what is left on", async () => {
    const { prompt, negativePrompt, line } = (await drawn(adults)) ?? assert.fail("no picture");
    assert.doesNotMatch(prompt, /blanket|fully covered/);
    assert.doesNotMatch(negativePrompt, /nudity|nude|topless|nsfw/);
    assert.match(negativePrompt, /child, teenager/);
    for (const name of ["a", "c"]) assert.match(line(name), /wearing (only .+|nothing at all)$/);
  });
  test("the Illustrator's connection comes first, then the chat's, then the default", async () => {
    const connections = ["one", "two", "three", "default"].map((id) => ({
      id, provider: "image_generation", defaultForAgents: String(id === "default"),
    }));
    const illustrator = { type: "illustrator", settings: JSON.stringify({ imageConnectionId: "two" }) };
    const cases = [
      [{ metadata: { illustratorImageConnectionId: "one", imageGenConnectionId: "three" }, agents: [illustrator] }, "one"],
      [{ metadata: { imageGenConnectionId: "three" }, agents: [illustrator] }, "two"],
      [{ metadata: { imageGenConnectionId: "three" } }, "three"],
      [{ metadata: { imageGenConnectionId: "deleted" } }, "default"],
    ];
    for (const [setup, expected] of cases) {
      const engine = await host({ connections, ...setup });
      engine.finishHand(NO_CHIPS, "b>a>c");
      await posted(engine);
      const { payload } = engine.calls.requests.find((call) => call.url === "/api/characters/avatar-generation");
      assert.equal(payload.connectionId, expected);
    }
  });
  test("a failed picture or a failed reaction is logged and stops nothing", async () => {
    const engine = await host({
      reactions: new Error("model down"),
      paint: () => {
        throw new Error("no picture today");
      },
    });
    engine.finishHand(NO_CHIPS, "b>a>c");
    assert.deepEqual(await posted(engine), { picture: "failed" });
    assert.equal(engine.messages.length, 2);
    assert.deepEqual(engine.calls.warnings.map(([, message]) => message).sort(), ["model down", "no picture today"]);
  });
  const generations = (engine) => engine.calls.requests.filter((call) => call.url === "/api/characters/avatar-generation");
  test("a failed picture is tried once more", async () => {
    let tries = 0;
    const engine = await host({
      paint: () => {
        if (++tries === 1) throw new Error("busy");
        return { image: `data:image/png;base64,${PNG}`, provider: "p", model: "m" };
      },
    });
    engine.finishHand(NO_CHIPS, "b>a>c");
    assert.deepEqual(await posted(engine), { picture: "ready" });
    assert.equal(generations(engine).length, 2);
  });
  test("the next hand's picture starts from the last one", async () => {
    const engine = await host();
    engine.finishHand(NO_CHIPS, "b>a>c");
    await posted(engine);
    engine.nextHand();
    await engine.request("POST", "/chat/hands/2");
    await engine.request("GET", "/chat/hands/game1/2/picture");
    const [first, second] = generations(engine);
    assert.equal(first.payload.referenceImages.length, 3);
    const previous = `data:image/png;base64,${Buffer.from("/api/gallery/file/chat/table.png").toString("base64")}`;
    assert.equal(second.payload.referenceImages[0], previous);
    assert.ok(second.payload.referenceImages.length <= 4);
  });
  test("draw settings: clothes_off skips a hand nobody lost on; manual draws nothing", async () => {
    const tie = await host();
    tie.finishHand({ ...NO_CHIPS, drawWhen: "clothes_off", clothing: { a: ["hat"], b: ["hat"], c: ["hat"] } }, "a=b=c");
    assert.deepEqual(await posted(tie), { picture: "none" });
    const manual = await host();
    manual.finishHand({ ...NO_CHIPS, drawWhen: "manual" }, "b>a>c");
    assert.deepEqual(await posted(manual), { picture: "none" });
    assert.equal(generations(tie).length + generations(manual).length, 0);
    const lost = await host();
    lost.finishHand({ ...NO_CHIPS, drawWhen: "clothes_off" }, "b>a>c");
    assert.deepEqual(await posted(lost), { picture: "ready" });
  });
  test("a manual picture uses the edited prompt when every card states an adult age", async () => {
    const engine = await host({ cards: { a: { age: 30 }, b: { age: 41 }, c: { age: 25 } } });
    engine.midHand(NO_CHIPS, "b>a>c");
    assert.deepEqual(await engine.request("POST", "/chat/picture", { prompt: "a moonlit porch" }), { picture: "ready" });
    const [call] = generations(engine);
    assert.equal(call.payload.promptOverrides[0].prompt, "a moonlit porch");
    const message = engine.messages.at(-1);
    assert.equal(JSON.parse(message.extra).stripPokerPicture, "game1");
    assert.equal(engine.calls.requests.find((c) => c.method === "PATCH").url, `/api/chats/chat/messages/${message.id}/extra`);
  });
  test("a covered table takes no edited prompt, but still draws its own", async () => {
    const engine = await host();
    engine.midHand(NO_CHIPS, "b>a>c");
    const refused = await engine.request("POST", "/chat/picture", { prompt: "everyone nude" });
    assert.equal(refused.status, 403);
    assert.equal(generations(engine).length, 0);
    assert.deepEqual(await engine.request("POST", "/chat/picture", {}), { picture: "ready" });
    const [call] = generations(engine);
    assert.doesNotMatch(call.payload.promptOverrides[0].prompt, /nude/);
    assert.match(call.payload.promptOverrides[0].negativePrompt, /nudity/);
  });
  test("a covered picture never starts from an uncovered one", async () => {
    const cards = { a: { age: 30 }, b: { age: 41 }, c: { age: 25 } };
    const engine = await host({ cards });
    engine.finishHand(NO_CHIPS, "b>a>c");
    await posted(engine);
    delete cards.c.age;
    engine.nextHand();
    await engine.request("POST", "/chat/hands/2");
    await engine.request("GET", "/chat/hands/game1/2/picture");
    const [, second] = generations(engine);
    const previous = `data:image/png;base64,${Buffer.from("/api/gallery/file/chat/table.png").toString("base64")}`;
    assert.ok(!second.payload.referenceImages.includes(previous));
  });
  test("a manual picture can replace a hand's failed one", async () => {
    let fail = true;
    const engine = await host({
      paint: () => {
        if (fail) throw new Error("down");
        return { image: `data:image/png;base64,${PNG}`, provider: "p", model: "m" };
      },
    });
    engine.finishHand(NO_CHIPS, "b>a>c");
    assert.deepEqual(await posted(engine), { picture: "failed" });
    fail = false;
    assert.deepEqual(await engine.request("POST", "/chat/picture", { hand: 1 }), { picture: "ready" });
    assert.equal(engine.calls.requests.find((c) => c.method === "PATCH").url, "/api/chats/chat/messages/m1/extra");
  });
  test("the prompt route shows what would be sent", async () => {
    const engine = await host();
    engine.midHand({ ...NO_CHIPS, clothing: { ...NO_CHIPS.clothing, a: ["socks"] } }, "b>a>c");
    const answer = await engine.request("GET", "/chat/picture/prompt");
    assert.equal(answer.guarded, true);
    assert.match(answer.prompt, /- a, an adult.*blanket/);
    assert.doesNotMatch(answer.prompt, /has just won/);
  });
  test("between hands, the prompt shown is the one drawn", async () => {
    const engine = await host();
    engine.finishHand(NO_CHIPS, "b>a>c");
    await posted(engine);
    const { prompt } = await engine.request("GET", "/chat/picture/prompt");
    await engine.request("POST", "/chat/picture", {});
    assert.equal(generations(engine).at(-1).payload.promptOverrides[0].prompt, prompt);
  });
  test("an edited picture is not where the next hand's picture starts", async () => {
    const engine = await host({ cards: { a: { age: 30 }, b: { age: 41 }, c: { age: 25 } } });
    engine.finishHand(NO_CHIPS, "b>a>c");
    await posted(engine);
    assert.deepEqual(await engine.request("POST", "/chat/picture", { prompt: "a moonlit porch" }), { picture: "ready" });
    engine.nextHand();
    await engine.request("POST", "/chat/hands/2");
    await engine.request("GET", "/chat/hands/game1/2/picture");
    const first = `data:image/png;base64,${Buffer.from("/api/gallery/file/chat/table.png").toString("base64")}`;
    assert.equal(generations(engine).at(-1).payload.referenceImages[0], first);
  });
  test("a game begun before the draw setting existed still draws every hand", async () => {
    const engine = await host();
    engine.finishHand(NO_CHIPS, "b>a>c");
    delete engine.game.view.config.drawWhen;
    assert.deepEqual(await posted(engine), { picture: "ready" });
  });
  test("a redraw of the last hand goes on the recap", async () => {
    let fail = true;
    const engine = await host({
      paint: () => {
        if (fail) throw new Error("down");
        return { image: `data:image/png;base64,${PNG}`, provider: "p", model: "m" };
      },
    });
    engine.finishHand({ chipMode: "none", clothing: { a: ["hat"], b: ["hat", "coat"], c: ["hat"] } }, "b>a>c");
    assert.deepEqual(await posted(engine), { picture: "failed" });
    fail = false;
    assert.deepEqual(await engine.request("POST", "/chat/picture", { hand: 1 }), { picture: "ready" });
    const recap = engine.messages.find((message) => message.content.startsWith("**Strip Poker — game over**"));
    assert.equal(engine.calls.requests.find((c) => c.method === "PATCH").url, `/api/chats/chat/messages/${recap.id}/extra`);
  });
  test("a large picture is kept, not lost while it is read", async () => {
    const big = "A".repeat(12 * 1024 * 1024);
    const saved = [];
    const engine = await host({ paint: () => ({ image: `data:image/jpeg;base64,${big}`, provider: "p", model: "m" }) });
    const images = engine.images;
    images.save = (chatId, data, ext) => (saved.push([data.length, ext]), `${chatId}/table.${ext}`);
    engine.finishHand(NO_CHIPS, "b>a>c");
    assert.deepEqual(await posted(engine), { picture: "ready" });
    assert.deepEqual(saved, [[big.length, "jpg"]]);
    assert.deepEqual(engine.calls.warnings, []);
  });
  test("without an image connection there is simply no picture", async () => {
    const engine = await host({ connections: [] });
    engine.finishHand(NO_CHIPS, "b>a>c");
    assert.deepEqual(await posted(engine), { picture: "none" });
    assert.deepEqual(engine.calls.warnings, []);
  });
  test("nothing is posted for a hand that is not over, or while the table is still playing", async () => {
    const engine = await host();
    engine.finishHand(NO_CHIPS, "b>a>c");
    assert.equal((await engine.request("POST", "/chat/hands/2")).status, 404);
    const busy = await host({ generating: true });
    busy.finishHand(NO_CHIPS, "b>a>c");
    assert.equal((await busy.request("POST", "/chat/hands/1")).status, 409);
    assert.equal(engine.messages.length + busy.messages.length, 2);
  });
});

describe("the Illustrator", () => {
  const ON = { enableAgents: true, activeAgentIds: ["tracker", "illustrator", "custom-gallery-illustrator-1"] };
  test("a game takes it off the chat and its end puts it back", async () => {
    const engine = await host({ metadata: { ...ON } });
    await engine.request("POST", "/chat/game/start");
    assert.deepEqual(engine.chat.metadata.activeAgentIds, ["tracker"]);
    await engine.request("POST", "/chat/game/end");
    assert.deepEqual(engine.chat.metadata.activeAgentIds, ["tracker", "illustrator", "custom-gallery-illustrator-1"]);
    assert.equal(engine.chat.metadata.stripPokerPausedAgents, undefined);
  });
  test("a chat without it is left exactly as it was", async () => {
    const engine = await host({ metadata: { enableAgents: true, activeAgentIds: ["tracker"] } });
    await engine.request("POST", "/chat/game/start");
    await engine.request("POST", "/chat/game/end");
    assert.deepEqual(engine.calls.metadata, []);
  });
  test("after an abandoned game the next game's end still puts it back", async () => {
    const engine = await host({ metadata: { ...ON } });
    await engine.request("POST", "/chat/game/start");
    await engine.request("POST", "/chat/game/start");
    await engine.request("POST", "/chat/game/end");
    const ids = engine.chat.metadata.activeAgentIds;
    assert.equal(ids.filter((id) => id === "illustrator").length, 1);
    assert.equal(ids.length, 3);
  });
  test("a character's start pauses it, and the game's last hand brings it back", async () => {
    const engine = await host({ metadata: { ...ON } });
    await engine.command.startConfig({ chatId: "chat", botCharacterIds: ["b", "c"], humanSeatId: "a" });
    assert.deepEqual(engine.chat.metadata.activeAgentIds, ["tracker"]);
    engine.finishHand({ chipMode: "none", clothing: { a: ["hat"], b: ["hat", "coat"], c: ["hat"] } }, "b>a>c");
    await posted(engine);
    assert.deepEqual(engine.chat.metadata.activeAgentIds, ["tracker", "illustrator", "custom-gallery-illustrator-1"]);
  });
  test("with the Engine's metadata queue, only the agent keys are patched", async () => {
    const engine = await host({ metadata: { ...ON, summaryEntries: ["kept"] }, queue: true });
    await engine.request("POST", "/chat/game/start");
    await engine.request("POST", "/chat/game/end");
    assert.deepEqual(engine.calls.metadata, []);
    assert.ok(engine.calls.patches.every((patch) => Object.keys(patch).every((key) => ["activeAgentIds", "stripPokerPausedAgents"].includes(key))));
    assert.deepEqual(engine.chat.metadata, { ...ON, summaryEntries: ["kept"] });
  });
});

/** Checks, calls or puts up the ante for whoever's turn it is. */
const passive = (view) => ({ type: view.yourActions?.canCheck ? "check" : "call" });
const answers = (move, lines) => (prompt) => (/There is no tool to call here/.test(prompt.at(-1).content) ? move : { reactions: lines });

describe("table talk", () => {
  const raised = async (config, setup = {}) => {
    const engine = await host({ reactions: { reactions: [{ id: "b", text: "B: Bold." }] }, ...setup });
    engine.midHand({ chipMode: "normal", clothing: NO_CHIPS.clothing, ...config }, "b>a>c");
    return engine;
  };
  /** The player to move raises, as often as asked. */
  const raise = (engine, times) => {
    for (let i = 0; i < times; i++) {
      const id = engine.engine.currentSeat(engine.game.state);
      const move = engine.engine.legalMoves(engine.game.state, id).find((m) => m.type === "raise" || m.type === "bet");
      const result = engine.engine.applyMove(engine.game.state, id, move);
      assert.ok(result.ok, result.error);
      engine.game.state = result.state;
    }
    engine.game.view = engine.engine.publicView(engine.game.state, "a");
  };
  test("quiet moves pass without a word or a model call; a raising war gets one", async () => {
    const engine = await raised({});
    raise(engine, 1);
    assert.deepEqual(await engine.request("POST", "/chat/talk"), { posted: false });
    assert.equal(engine.calls.model.length, 0);
    raise(engine, 1);
    assert.deepEqual(await engine.request("POST", "/chat/talk"), { posted: true });
    assert.deepEqual([engine.messages.at(-1).characterId, engine.messages.at(-1).content], ["b", "Bold."]);
    assert.deepEqual(await engine.request("POST", "/chat/talk"), { posted: false });
    assert.equal(engine.calls.model.length, 1);
  });
  test("the setting makes it chattier or leaves it to the end of the hand", async () => {
    const chatty = await raised({ tableTalk: "chatty" });
    raise(chatty, 1);
    assert.deepEqual(await chatty.request("POST", "/chat/talk"), { posted: true });
    const quiet = await raised({ tableTalk: "quiet" });
    raise(quiet, 3);
    assert.deepEqual(await quiet.request("POST", "/chat/talk"), { posted: false });
  });
  test("a character who only deals joins in, and new cards on the table give them something to say", async () => {
    const engine = await host({ reactions: { reactions: [{ id: "c", text: "Eyes on the flop." }] } });
    const config = { chipMode: "normal", tableTalk: "chatty", dealerCharacterId: "c", clothing: NO_CHIPS.clothing };
    let state = engine.engine.setup(engine.engine.normalizeConfig({ gameId: "game1", ...config }), table("a", "b"), 1);
    while (engine.engine.publicView(state, "a").street === "preflop") {
      const id = engine.engine.currentSeat(state);
      const moves = engine.engine.legalMoves(state, id).map((move) => move.type);
      state = engine.engine.applyMove(state, id, { type: moves.includes("check") ? "check" : "call" }).state;
    }
    engine.game.view = engine.engine.publicView(state, "a");
    assert.deepEqual(await engine.request("POST", "/chat/talk"), { posted: true });
    assert.equal(engine.messages.at(-1).characterId, "c");
  });
  test("the Engine has no dealer lines to wait for, which would lose the move after them", async () => {
    const { engine } = await host();
    assert.equal(engine.silentBotMoves, true);
    assert.equal(engine.drainAnnouncements, undefined);
  });
  test("nobody's cards are in the prompt", async () => {
    const engine = await raised({ tableTalk: "chatty" });
    raise(engine, 1);
    await engine.request("POST", "/chat/talk");
    const prompt = engine.calls.model[0].prompt.map((m) => m.content).join("\n");
    assert.doesNotMatch(prompt, /\b(10|[2-9TJQKA])[♠♥♦♣]/);
  });
  test("a line that comes after the hand is over is dropped", async () => {
    const engine = await host({
      reactions: () => {
        engine.finishHand(NO_CHIPS, "b>a>c");
        return { reactions: [{ id: "b", text: "Too late" }] };
      },
    });
    engine.midHand({ chipMode: "normal", tableTalk: "chatty", clothing: NO_CHIPS.clothing }, "b>a>c");
    raise(engine, 1);
    assert.deepEqual(await engine.request("POST", "/chat/talk"), { posted: false });
    assert.equal(engine.messages.length, 1);
  });
  test("a hand nobody has anything to say about gets no lines, and no warning", async () => {
    const engine = await host({ reactions: { reactions: [] } });
    engine.finishHand(NO_CHIPS, "b>a>c");
    await posted(engine);
    assert.equal(engine.messages.length, 2);
    assert.deepEqual(engine.calls.warnings, []);
  });
  test("someone may answer back once, but not more", async () => {
    const line = (id, text) => ({ id, text });
    const engine = await host({ reactions: { reactions: [line("b", "1"), line("c", "2"), line("b", "3"), line("b", "4")] } });
    engine.finishHand(NO_CHIPS, "b>a>c");
    await posted(engine);
    assert.deepEqual(engine.messages.slice(2).map((m) => m.content), ["1", "2", "3"]);
  });
  test("the reactions know how the hand was played, how much a loss shows, and whose losses run on", async () => {
    const engine = await host();
    engine.finishHand(NO_CHIPS, "b>a>c");
    engine.game.state.lastOutcome.losingRun = { a: 3 };
    engine.game.view = engine.engine.publicView(engine.game.state, "a");
    await posted(engine);
    const prompt = engine.calls.model.at(-1).prompt[1].content;
    assert.match(prompt, /# How it was played\n- /);
    assert.match(prompt, /a just lost: coat \(.*hand 3 in a row/);
    assert.match(prompt, /Shown: /);
  });
  test("without the chat's own connection, the agents' model speaks", async () => {
    const engine = await host({ missingModel: "chat-model" });
    engine.finishHand(NO_CHIPS, "b>a>c");
    await posted(engine);
    assert.deepEqual(engine.calls.model[0].request, { chatConnectionId: "chat-model" });
  });
});

describe("in a Roleplay chat", () => {
  const line = [{ id: "b", text: "B shrugs." }, { id: "scene", text: "The lamp flickers as B shrugs." }];
  const seated = async (setup = {}) => {
    const engine = await host({ mode: "roleplay", reactions: answers({ action: "call" }, line), ...setup });
    const started = await engine.request("POST", "/chat/table/start", {
      botCharacterIds: ["b", "c"],
      config: { ...NO_CHIPS, gameId: "rp", drawWhen: "manual" },
    });
    return { engine, started };
  };
  /** Plays until the hand is over, the user passively. */
  const playOut = async (engine) => {
    for (let i = 0; i < 60; i++) {
      const { view } = await engine.request("GET", "/chat/table/state");
      if (view.status !== "active") return view;
      if (view.currentSeatId === "a") {
        const move = await engine.request("POST", "/chat/table/move", { move: passive(view) });
        assert.ok(move.ok, move.error);
      } else await engine.request("POST", "/chat/table/bot");
    }
    throw new Error("The hand never ended.");
  };
  test("a game starts, is kept in the package's own files, and survives a restart", async () => {
    const { engine, started } = await seated();
    assert.equal(started.ok, true);
    assert.deepEqual(started.view.seats.map((seat) => seat.displayName).sort(), ["A", "B", "C"]);
    assert.deepEqual([...engine.files.keys()], ["tables/chat.json"]);
    const again = await host({ mode: "roleplay", files: engine.files });
    assert.deepEqual((await again.request("GET", "/chat/table/state")).view, (await engine.request("GET", "/chat/table/state")).view);
  });
  test("the characters play their turns, and the hand is told as narration", async () => {
    const { engine } = await seated();
    const view = await playOut(engine);
    await engine.request("POST", "/chat/hands/1");
    await engine.request("GET", "/chat/hands/rp/1/reactions");
    const [, outcome, reaction] = engine.messages;
    assert.deepEqual([outcome.role, outcome.characterId], ["narrator", null]);
    assert.match(outcome.content, /^\*[^\n]+\*$/);
    assert.doesNotMatch(outcome.content, /with (pair|straight|flush|full house|royal)/);
    assert.deepEqual([reaction.role, reaction.characterId, reaction.content], ["narrator", null, "The lamp flickers as B shrugs."]);
    assert.ok(view.lastOutcome);
  });
  test("where each character replies on their own, they react on their own", async () => {
    const { engine } = await seated({ metadata: { groupChatMode: "individual" } });
    await playOut(engine);
    await engine.request("POST", "/chat/hands/1");
    await engine.request("GET", "/chat/hands/rp/1/reactions");
    assert.deepEqual(engine.messages.slice(2).map((m) => [m.role, m.characterId, m.content]), [["assistant", "b", "B shrugs."]]);
  });
  test("a model that fails or names an illegal move still leaves a table that plays on", async () => {
    for (const reactions of [new Error("model down"), answers({ action: "raise", amount: -5 }, []), answers("hm", [])]) {
      const { engine } = await seated({ reactions });
      assert.ok((await playOut(engine)).lastOutcome);
    }
  });
  test("a move out of turn or against the rules is refused with the table as it is", async () => {
    const { engine } = await seated();
    for (;;) {
      const { view } = await engine.request("GET", "/chat/table/state");
      if (view.currentSeatId === "a") break;
      await engine.request("POST", "/chat/table/bot");
    }
    const answer = await engine.request("POST", "/chat/table/move", { move: { type: "next_hand" } });
    assert.equal(answer.status, 409);
    assert.equal(answer.view.currentSeatId, "a");
  });
  test("leaving clears the table; the Illustrator rests only in between", async () => {
    const { engine } = await seated({ metadata: { activeAgentIds: ["illustrator", "strip-poker"] } });
    assert.deepEqual(engine.chat.metadata.activeAgentIds, ["strip-poker"]);
    assert.deepEqual(await engine.request("POST", "/chat/table/resign"), { ok: true });
    assert.deepEqual(engine.chat.metadata.activeAgentIds, ["strip-poker", "illustrator"]);
    assert.equal((await engine.request("GET", "/chat/table/state")).view, null);
    assert.equal(engine.files.size, 0);
  });
  test("the roleplay's own replies know the table; other chats are told nothing", async () => {
    const { engine } = await seated();
    const told = await engine.context({ chatId: "chat", mode: "roleplay" });
    assert.match(told, /strip poker/i);
    assert.match(told, /blue dress/);
    assert.equal(await engine.context({ chatId: "chat", mode: "conversation" }), null);
    await engine.request("POST", "/chat/table/resign");
    assert.equal(await engine.context({ chatId: "chat", mode: "roleplay" }), null);
  });
  test("the setup's age rule holds here too, and a Conversation keeps the Engine's table", async () => {
    const { engine, started } = await seated({ cards: { c: { age: 16 } } });
    assert.equal(started.status, 403);
    assert.equal(engine.files.size, 0);
    assert.equal((await (await host()).request("POST", "/chat/table/start", { botCharacterIds: ["b"] })).status, 400);
  });
});
