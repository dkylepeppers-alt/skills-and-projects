// Splits a Wardrobe outfit's prose into the articles a player can put up, and says what an article covers.
// A word list, not a model call: it is instant and repeatable, and the player corrects the list in the setup screen.

type Layer = "outer" | "accessory" | "feet" | "full" | "top" | "bottom" | "legs" | "under";

const GARMENTS: Record<Layer, string> = {
  outer: "coat overcoat raincoat trenchcoat jacket blazer cardigan hoodie cloak cape shawl poncho parka vest waistcoat robe kimono haori duster windbreaker shrug bolero",
  accessory:
    "hat cap beanie beret hood helmet crown tiara headband hairband ribbon bow scarf tie necktie bowtie glove gauntlet mitten belt sash corsage necklace choker collar pendant bracelet bangle ring earring glasses sunglasses goggles mask watch brooch anklet veil apron harness wristband armband",
  feet: "shoe boot heels stiletto pumps sneaker trainer sandal loafer slipper flats clog moccasin flip-flop",
  full: "dress gown sundress minidress jumpsuit romper overall dungaree uniform suit tuxedo catsuit yukata qipao cheongsam pajama pyjama onesie toga tunic armor armour",
  top: "shirt t-shirt tee blouse top sweater sweatshirt jumper pullover turtleneck polo tank camisole cami bodysuit corset bustier jersey henley halter undershirt",
  bottom: "pants trousers jeans shorts skirt miniskirt leggings slacks chinos joggers sweatpants kilt breeches capris culottes hakama",
  legs: "sock stocking tights pantyhose thigh-high knee-high garter legwarmer fishnet",
  under: "bra bralette brassiere panties briefs boxers underwear underpants knickers thong lingerie slip teddy bikini swimsuit swimwear trunks loincloth",
};

const LAYER_OF = new Map<string, Layer>();
for (const [layer, words] of Object.entries(GARMENTS)) {
  for (const word of words.split(" ")) LAYER_OF.set(word, layer as Layer);
}
/** The order articles are put up in: what comes off first at a card table. */
const ORDER: Layer[] = ["accessory", "outer", "feet", "legs", "full", "top", "bottom", "under"];

function layerOfWord(word: string): Layer | null {
  const plain = word.toLowerCase().replace(/[^a-z-]/g, "");
  return (
    LAYER_OF.get(plain) ??
    LAYER_OF.get(plain.replace(/s$/, "")) ??
    LAYER_OF.get(plain.replace(/(x|ch|sh|s)es$/, "$1")) ??
    LAYER_OF.get(plain.replace(/-/g, "")) ??
    // "peacoat", "nightshirt", "sundresses"
    LAYER_OF.get(/^(?!un|ad|w?hat|that|chat|somewhat).+?(coat|jacket|shirt|skirt|dress|pants|boot|shoe|sock|hat)(?:s|es)?$/.exec(plain)?.[1] ?? "") ??
    null
  );
}

/** What kind of garment an item's name says it is: its last garment word ("leather jacket belt" is a belt). */
export function garmentLayer(item: string): Layer | null {
  const words = item.split(/\s+/);
  for (let i = words.length - 1; i >= 0; i--) {
    const layer = layerOfWord(words[i]!);
    if (layer) return layer;
  }
  return null;
}

const LEAD_IN =
  /^(?:(?:and|with|plus|also|then|over|under|underneath|beneath|atop|paired|topped|completed|finished|matched|by|on|in|of|is|are|has|have|she|he|they|it|her|his|their|its|your|my|wears?|wearing|dressed|sports?|sporting|dons?|a|an|the|some|pair|pairs)[\s,:]+)+/i;

/** The items in one phrase: each garment word (or run of them, "leather jacket belt") with up to five words before it. */
function itemsFrom(phrase: string): string[] {
  const words = phrase
    // "- Top: white blouse"
    .replace(/^\s*[-•·]\s*/, "")
    .replace(/^\s*[A-Za-z /]{2,20}:\s*/, "")
    .split(/\s+/)
    .filter(Boolean);
  const items: string[] = [];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    if (!layerOfWord(words[i]!) || (i + 1 < words.length && layerOfWord(words[i + 1]!))) continue;
    const name = words
      .slice(Math.max(start, i - 5), i + 1)
      .join(" ")
      // "what he calls a baker's cap"
      .replace(/^.*\s(?:a|an|the|some|his|her|their)\s+/i, "")
      .replace(LEAD_IN, "")
      .replace(/[^\p{L}\p{N}]+$/u, "");
    if (name) items.push(name);
    start = i + 1;
  }
  return items;
}

/** An outfit description as separate articles, outermost first. Empty when it names nothing recognizable. */
export function parseOutfit(description: string): string[] {
  const phrases = description
    .replace(/\([^)]*\)|\bon top\b/gi, " ")
    .replace(/[*_"“”]/g, "")
    .split(/[,;.\n&+/]|\s(?:and|with|over|under|underneath|beneath|atop|plus|in|into|onto|through|around|at|from|for|that|which)\s/i)
    .flatMap(itemsFrom);
  const seen = new Set<string>();
  const items = phrases.filter((item) => {
    const key = item.toLowerCase();
    return seen.has(key) ? false : (seen.add(key), true);
  });
  const rank = (item: string) => ORDER.indexOf(garmentLayer(item) ?? "top");
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.i - b.i)
    .map(({ item }) => item);
}

/** Whether the articles cover the body as ordinary clothes do. Underwear and swimwear alone do not. */
export function coversBody(items: readonly string[]): boolean {
  const layers = new Set(items.map(garmentLayer));
  return layers.has("full") || (layers.has("top") && layers.has("bottom"));
}
