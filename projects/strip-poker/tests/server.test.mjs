// The package's server side: the clothes it reads for the setup screen, and what it does after a hand. The Engine is a
// stand-in that records what is asked of it.
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { callDown, deal, packageFolder, table } from "./helpers.mjs";

const { activate, selfCheck } = await import(pathToFileURL(join(packageFolder, "server.mjs")).href);
const PNG = "iVBORw0KGgo=";

async function host({ outfits = {}, cards = {}, connections, agents = [], metadata = {}, reactions, paint, generating = false } = {}) {
  const chat = { characterIds: ["b", "c"], personaId: "a", connectionId: "chat-model", metadata };
  const calls = { requests: [], model: [], warnings: [] };
  const messages = [{ id: "m0", role: "user", characterId: null, content: "Deal me in.", extra: "{}" }];
  const game = { view: null };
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
    if (method === "PATCH") return {};
    throw new Error(`Unexpected ${method} ${url}`);
  };
  let engine, command, routes;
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
      media: { read: async () => ({ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" }) },
      registerTurnGameEngine: (registered) => ((engine = registered), () => {}),
      registerConversationCommand: (registered) => ((command = registered), () => {}),
      registerRoutes: async (registered, options) => ((routes = { registered, options }), () => {}),
      runtime: {
        json: { parseJsonish: JSON.parse },
        logger: { warn: (error, message) => calls.warnings.push([message, error.message]) },
        languageModels: {
          resolveForRequest: async (request) => ({
            async chatComplete(prompt) {
              calls.model.push({ request, prompt });
              if (reactions instanceof Error) throw reactions;
              return { content: JSON.stringify(reactions ?? { reactions: [{ id: "c", text: "Ha!" }, { id: "b", text: "My boots…" }, { id: "a", text: "I speak for you" }] }) };
            },
          }),
        },
        persistence: {
          getChat: async (id) => (id === "chat" ? chat : null),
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
        integrations: {
          images: { save: (chatId) => `${chatId}/table.png`, addToChatGallery: async () => ({ id: "g1" }) },
        },
      },
    },
  });
  const request = async (method, path) => {
    for (const route of routes.registered) {
      const names = [];
      const pattern = route.path.replace(/:(\w+)/g, (_, name) => (names.push(name), "([^/]+)"));
      const match = new RegExp(`^${pattern}$`).exec(path);
      if (route.method !== method || !match) continue;
      const params = Object.fromEntries(names.map((name, i) => [name, match[i + 1]]));
      const result = await route.handler(new Request("http://x"), { params, body: undefined });
      return result instanceof Response ? { status: result.status, ...(await result.json()) } : result;
    }
    throw new Error(`No route ${method} ${path}`);
  };
  const finishHand = (config, cardsRank) => {
    const state = callDown(engine, deal(engine, table("a", "b", "c"), { gameId: "game1", ...config }, cardsRank));
    game.view = engine.publicView(state, "a");
    return state;
  };
  return { calls, messages, command, routes, request, finishHand, chat };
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
  test("what is not clothing is left out, and no outfit is an empty list", async () => {
    assert.deepEqual(await itemsOf("A relaxed look with her hair down, smiling."), []);
    const { seats } = await (await host()).request("GET", "/chat/seats");
    assert.deepEqual(seats.map(({ seatId, human, name, outfit, items }) => ({ seatId, human, name, outfit, items })), [
      { seatId: "a", human: true, name: "A", outfit: null, items: [] },
      { seatId: "b", human: false, name: "B", outfit: null, items: [] },
      { seatId: "c", human: false, name: "C", outfit: null, items: [] },
    ]);
  });
  test("a game a character starts deals everyone in with their outfit; a card under 18 is not seated", async () => {
    const { command } = await host({ outfits: { b: "A red dress and black heels" }, cards: { c: { description: "Age: 16" } } });
    const start = await command.startConfig({ chatId: "chat", botCharacterIds: ["b", "c"], humanSeatId: "a" });
    assert.deepEqual(start.botCharacterIds, ["b"]);
    assert.deepEqual(start.config.clothing.b, ["black heels", "red dress"]);
  });
  test("any one stated age under 18 keeps a card from the table, whichever field gives it", async () => {
    for (const c of [
      { age: 30, extensions: { appearance: "c has red hair", age: 15 } },
      { age: 15, extensions: { appearance: "c has red hair", age: 30 } },
      { extensions: { appearance: "c has red hair", age: "" }, age: 16 },
      { age: 30, description: "c is a sailor.\nAge: 16" },
      { age: "sixteen" },
      { age: "about sixteen" },
      { age: "~16" },
      { age: "approx. 16" },
      { age: "16yrs" },
      { age: 30, description: "c is a sailor.\nAge: sixteen" },
      { age: 30, scenario: "Age: 15" },
    ]) {
      const { command } = await host({ cards: { c } });
      const start = await command.startConfig({ chatId: "chat", botCharacterIds: ["b", "c"], humanSeatId: "a" });
      assert.deepEqual(start.botCharacterIds, ["b"], JSON.stringify(c));
    }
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
    assert.deepEqual(request, { chatConnectionId: "chat-model" });
    assert.match(prompt[0].content, /b is a sailor/);
    assert.match(prompt[1].content, /Deal me in/);
    assert.match(prompt[1].content, /- c: shirt and skirt/);
    assert.match(prompt[1].content, /- a: coat/);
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
    const younger = (words) => ({ ...adults, c: { age: 25, description: `c is ${words}.` } });
    for (const cards of [
      {},
      { ...adults, b: {} },
      { ...adults, b: { description: "b looks after her 45-year-old mother." } },
      { ...adults, b: { age: "sixteen" } },
      { ...adults, b: { age: "unknown" } },
      { ...adults, b: { age: 30, description: "Age: 16" } },
      { ...adults, b: { age: 30, description: "b and her 12-year-old sister" } },
      { ...adults, b: { age: 30, scenario: "b is a schoolgirl" } },
      { ...adults, b: { age: 30, first_mes: "b is seventeen years old" } },
      younger("a high school student"),
      younger("a 7th grader"),
      younger("a freshman in high school"),
      younger("teenaged"),
      younger("a preteen"),
      younger("one of the minors"),
      younger("age 16 in this story"),
      younger("16 years of age"),
      younger("a girl who just turned 15"),
      younger("a girl who just turned fifteen"),
      younger("a 16-yo"),
      younger("a 16-y/o"),
      younger("sixteen years of age"),
      younger("aged sixteen"),
      younger("she is sixteen"),
      younger("she is only 16."),
      younger("I'm 16 and bored"),
      younger("she’s now 15"),
      younger("she turns sixteen soon"),
      { ...adults, b: { age: 30, extensions: { appearance: "b has red hair", age: "" } }, c: { age: 25, extensions: { age: 15 } } },
      { ...adults, b: { age: 30, extensions: { appearance: "b has red hair", age: 15 } } },
      { ...adults, b: { age: 30, extensions: { appearance: "b has red hair", profile: { age: 15 } } } },
      { ...adults, b: { description: "b's notes say she is an adult.", scenario: "Age: 30" } },
    ]) {
      const picture = await drawn(cards);
      if (!picture) continue;
      const { line, negativePrompt } = picture;
      assert.match(line("a"), /wrapped from the shoulders down in a large thick blanket$/);
      assert.match(line("c"), /wrapped from the shoulders down in a large thick blanket$/);
      assert.match(negativePrompt, /nudity/);
    }
  });
  test("in a guarded picture, revealing wear counts as uncovered", async () => {
    const engine = await host();
    engine.finishHand({ ...NO_CHIPS, clothing: { ...NO_CHIPS.clothing, c: ["see through blouse", "skirt"] } }, "b>a>c");
    await posted(engine);
    const { payload } = engine.calls.requests.find((call) => call.url === "/api/characters/avatar-generation");
    const c = payload.promptOverrides[0].prompt.split("\n").find((row) => row.startsWith("- c,"));
    assert.match(c, /blanket$/);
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
